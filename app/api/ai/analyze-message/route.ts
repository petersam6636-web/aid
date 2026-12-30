import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import {
  formatBusinessContext,
  getGeminiClient,
  getGeminiModelName,
  hasGeminiConfig,
  isBlankOrSystemOnlyMessage,
  mapGeminiError,
  normalizePriority,
  previewMessageText,
  verifyAuthenticatedBusinessOwner,
} from "@/lib/ai/gemini-server";
import type { AnalyzedMessageResult } from "@/lib/ai/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: Request) {
  if (!hasSupabaseConfig()) {
    return NextResponse.json(
      { error: "Supabase is not configured on this server." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "A valid JSON request body is required." },
      { status: 400 },
    );
  }
  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 },
    );
  }

  const conversationId = readString(body.conversationId);
  const requestedMessageId = readString(body.messageId) || null;
  const generateDraft = body.generateDraft !== false;
  const forceDraft = body.forceDraft === true;

  if (!conversationId || conversationId === "announcement") {
    return NextResponse.json(
      { error: "A valid customer conversationId is required." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const auth = await verifyAuthenticatedBusinessOwner(supabase);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { userId, project } = auth;

  // Verify the authenticated business owner belongs to this conversation in their own project
  const { data: members, error: membersError } = await supabase
    .from("conversation_members")
    .select("user_id,project_id")
    .eq("conversation_id", conversationId)
    .eq("project_id", project.id);

  if (membersError) {
    return NextResponse.json(
      { error: "Could not verify conversation membership." },
      { status: 500 },
    );
  }

  const ownerIsMember = (members ?? []).some((row) => row.user_id === userId);
  if (!ownerIsMember) {
    return NextResponse.json(
      { error: "You do not have access to this conversation." },
      { status: 403 },
    );
  }

  const customerMember = (members ?? []).find((row) => row.user_id !== userId);
  const customerId = customerMember?.user_id ?? "";

  const [messagesResult, customerRoleResult, servicesResult] = await Promise.all([
    supabase
      .from("messages")
      .select("id,conversation_id,sender_id,content,is_read,attachments,user_deleted,created_at")
      .eq("conversation_id", conversationId)
      .eq("user_deleted", false)
      .order("created_at", { ascending: false })
      .limit(15),
    customerId
      ? supabase
          .from("roles")
          .select("user_id,user_name,photo")
          .eq("user_id", customerId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("services")
      .select("service_name,price,category")
      .eq("project_id", project.id)
      .limit(15),
  ]);

  if (messagesResult.error) {
    return NextResponse.json(
      { error: "Could not load conversation messages." },
      { status: 500 },
    );
  }

  const chronological = [...(messagesResult.data ?? [])].reverse();
  if (chronological.length === 0) {
    return NextResponse.json(
      { error: "This conversation has no messages yet." },
      { status: 404 },
    );
  }

  const targetMessage = requestedMessageId
    ? chronological.find((msg) => msg.id === requestedMessageId) ??
      chronological.at(-1)!
    : chronological.at(-1)!;

  const customerName =
    customerRoleResult.data?.user_name?.trim() || "Customer";
  const customerPhoto = customerRoleResult.data?.photo ?? null;

  // Check if the message is blank/system or sent by the business itself
  if (
    targetMessage.sender_id === userId ||
    isBlankOrSystemOnlyMessage(
      targetMessage.content,
      targetMessage.attachments,
      targetMessage.sender_id,
    )
  ) {
    const result: AnalyzedMessageResult = {
      messageId: targetMessage.id,
      conversationId,
      customerId,
      customerName,
      customerPhoto,
      messagePreview: previewMessageText(
        targetMessage.content,
        targetMessage.attachments,
      ),
      fullMessage: targetMessage.content ?? "",
      createdAt: targetMessage.created_at,
      priority: "low",
      needsReply: false,
      isFollowUp: false,
      followUpCount: 0,
      alreadyAnswered: targetMessage.sender_id === userId,
      category: "System or outgoing",
      reason: "This message does not require a customer reply alert.",
      suggestedReply: null,
      skippedReason: "not_customer_message",
    };
    return NextResponse.json(result);
  }

  // Determine whether the business already replied after the target message
  const targetIndex = chronological.findIndex(
    (msg) => msg.id === targetMessage.id,
  );
  const laterBusinessReply =
    targetIndex >= 0 &&
    chronological
      .slice(targetIndex + 1)
      .some((msg) => msg.sender_id === userId);

  // Count consecutive trailing customer messages (follow-ups)
  let followUpCount = 0;
  for (let i = targetIndex; i >= 0; i -= 1) {
    if (chronological[i].sender_id === userId) break;
    followUpCount += 1;
  }
  const isFollowUp = followUpCount >= 2;

  if (laterBusinessReply && !forceDraft) {
    const result: AnalyzedMessageResult = {
      messageId: targetMessage.id,
      conversationId,
      customerId,
      customerName,
      customerPhoto,
      messagePreview: previewMessageText(
        targetMessage.content,
        targetMessage.attachments,
      ),
      fullMessage: targetMessage.content ?? "",
      createdAt: targetMessage.created_at,
      priority: "low",
      needsReply: false,
      isFollowUp,
      followUpCount,
      alreadyAnswered: true,
      category: "Already answered",
      reason: "You have already replied to this message.",
      suggestedReply: null,
    };
    return NextResponse.json(result);
  }

  if (!hasGeminiConfig()) {
    return NextResponse.json(
      {
        error:
          "BuzAid AI is not configured yet. Add GERMINI_API_KEY in Settings > Secrets to enable AI analysis.",
      },
      { status: 503 },
    );
  }

  const transcript = chronological
    .map((msg) => {
      const role = msg.sender_id === userId ? "Business" : "Customer";
      const text =
        msg.content?.trim() ||
        (Array.isArray(msg.attachments) && msg.attachments.length > 0
          ? "[Sent attachment]"
          : "[Empty message]");
      const status = msg.is_read ? "read" : "unread";
      return `[${msg.created_at}] ${role} (${status}): ${text}`;
    })
    .join("\n");

  const businessContext = formatBusinessContext(
    project,
    servicesResult.data ?? [],
  );

  const systemInstruction = `You are BuzAid AI, a thoughtful customer-communication assistant for a local service business.
Analyze the latest customer message using the FULL conversation context and business details.

Classification guidelines (use judgment, NOT rigid keyword rules):
- "high": genuine complaints, serious service problems, urgent payment/billing/transaction issues, customers repeatedly following up after no reply, urgent issues affecting an active booking/visit, or requests needing immediate manager attention. Do NOT classify every mild complaint or casual question as an emergency.
- "normal": ordinary service inquiries, pricing/opening-hours/availability questions, appointment or booking requests, polite questions that need a helpful reply but are not urgent.
- "low": simple greetings ("hi", "hello"), brief acknowledgements ("ok", "thanks"), routine informational notes, queue cancellation notices, or messages already answered that do not need a reply.

Rules for suggestedReply:
- ${generateDraft ? "When needsReply is true (or forceDraft is true), write a warm, concise, professional reply draft (1-3 sentences) grounded strictly in the provided Business Details. Never invent prices, hours, refunds, or promises not stated in the context; if unsure, offer to check and confirm." : "Set suggestedReply to null."}
- Never claim a message has been sent automatically; it is strictly a draft for manager review.
- Keep "reason" concise (under 18 words) explaining why this priority was chosen.
- Keep "category" short (2-3 words, e.g. "Payment issue", "Service complaint", "Price inquiry", "Follow-up", "Greeting").`;

  const prompt = `Business details:
${businessContext}

Follow-up context: customer has sent ${followUpCount} consecutive unanswered message(s). Target message ID: ${targetMessage.id}. Force draft: ${forceDraft ? "yes" : "no"}.

Conversation history (oldest to newest):
${transcript}

Analyze the target customer message: "${targetMessage.content?.trim() || "[Attachment]"}"`;

  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: getGeminiModelName(),
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            priority: { type: "string", enum: ["high", "normal", "low"] },
            needsReply: { type: "boolean" },
            isFollowUp: { type: "boolean" },
            category: { type: "string" },
            reason: { type: "string" },
            suggestedReply: { type: "string" },
          },
          required: ["priority", "needsReply", "isFollowUp", "category", "reason"],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error("Empty response from Gemini API.");
    }

    const parsed = JSON.parse(rawText) as {
      priority?: unknown;
      needsReply?: unknown;
      isFollowUp?: unknown;
      category?: unknown;
      reason?: unknown;
      suggestedReply?: unknown;
    };

    const priority = normalizePriority(parsed.priority);
    const needsReply =
      parsed.needsReply === true || forceDraft
        ? parsed.needsReply === true
        : priority !== "low";
    const suggestedReplyRaw =
      typeof parsed.suggestedReply === "string"
        ? parsed.suggestedReply.trim()
        : "";

    const result: AnalyzedMessageResult = {
      messageId: targetMessage.id,
      conversationId,
      customerId,
      customerName,
      customerPhoto,
      messagePreview: previewMessageText(
        targetMessage.content,
        targetMessage.attachments,
      ),
      fullMessage: targetMessage.content ?? "",
      createdAt: targetMessage.created_at,
      priority,
      needsReply,
      isFollowUp: parsed.isFollowUp === true || isFollowUp,
      followUpCount,
      alreadyAnswered: laterBusinessReply,
      category:
        typeof parsed.category === "string" && parsed.category.trim()
          ? parsed.category.trim()
          : priority === "high"
            ? "Needs attention"
            : priority === "low"
              ? "Low priority"
              : "Customer inquiry",
      reason:
        typeof parsed.reason === "string" && parsed.reason.trim()
          ? parsed.reason.trim()
          : "Analyzed based on conversation context.",
      suggestedReply:
        generateDraft && (needsReply || forceDraft) && suggestedReplyRaw
          ? suggestedReplyRaw
          : null,
    };

    return NextResponse.json(result);
  } catch (error) {
    console.error("BuzAid AI analyze-message error:", error);
    const mapped = mapGeminiError(error);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status },
    );
  }
}
