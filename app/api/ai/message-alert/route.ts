import { NextResponse } from "next/server";
import { requireBusinessOwner } from "@/lib/ai/auth";
import {
  formatBusinessContext,
  getGeminiModelName,
  hasChatGeminiConfig,
  isBlankOrSystemOnlyMessage,
  mapGeminiError,
  normalizePriority,
  previewMessageText,
  runWithChatGerminiFailover,
  type MessagePriority,
} from "@/lib/ai/gemini-server";
import { getServerCustomerMessageMonitoring } from "@/lib/ai/settings-server";

type CachedAlertResult = {
  messageId: string;
  conversationId: string;
  customerName: string;
  preview: string;
  createdAt: string;
  priority: MessagePriority;
  needsReply: boolean;
  category: string;
  reason: string;
  suggestedReply: string | null;
  analyzedAt: number;
};

// Bounded in-memory cache so unchanged messages are never analyzed repeatedly
const analysisCache = new Map<string, CachedAlertResult>();
const MAX_CACHE_SIZE = 250;

function storeCache(key: string, value: CachedAlertResult) {
  if (analysisCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = analysisCache.keys().next().value;
    if (oldestKey) analysisCache.delete(oldestKey);
  }
  analysisCache.set(key, value);
}

export async function POST(request: Request) {
  const auth = await requireBusinessOwner();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Please send a valid JSON request." },
      { status: 400 },
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const conversationId =
    typeof record.conversationId === "string" ? record.conversationId.trim() : "";
  const messageId =
    typeof record.messageId === "string" ? record.messageId.trim() : "";
  const clientFlagEnabled = record.customerMessageMonitoring === true;

  if (!conversationId || conversationId === "announcement" || !messageId) {
    return NextResponse.json(
      { error: "Valid conversationId and messageId are required." },
      { status: 400 },
    );
  }

  // Strictly enforce AI Customer Message Monitoring toggle server-side
  const serverSetting = await getServerCustomerMessageMonitoring(auth.context);
  const monitoringEnabled = serverSetting.persistedInDatabase
    ? serverSetting.customerMessageMonitoring
    : clientFlagEnabled;

  if (!monitoringEnabled) {
    return NextResponse.json(
      {
        error:
          "AI Customer Message Monitoring is disabled. Enable it in Settings first.",
      },
      { status: 403 },
    );
  }

  const { supabase, user, project } = auth.context;
  const cacheKey = `${project.id}:${messageId}`;
  const cached = analysisCache.get(cacheKey);
  if (cached) {
    return NextResponse.json({ ...cached, cached: true });
  }

  // Verify conversation belongs strictly to this authenticated business owner
  const { data: members, error: membersError } = await supabase
    .from("conversation_members")
    .select("user_id, project_id")
    .eq("conversation_id", conversationId)
    .eq("project_id", project.id);

  if (membersError) {
    return NextResponse.json(
      { error: "Could not verify conversation ownership." },
      { status: 500 },
    );
  }

  const isOwnerMember = (members ?? []).some((m) => m.user_id === user.id);
  if (!isOwnerMember) {
    return NextResponse.json(
      { error: "You do not have access to this conversation." },
      { status: 403 },
    );
  }

  const customerMember = (members ?? []).find((m) => m.user_id !== user.id);
  const customerId = customerMember?.user_id ?? "";

  const [messagesRes, customerRes, servicesRes] = await Promise.all([
    supabase
      .from("messages")
      .select("id, sender_id, content, is_read, attachments, user_deleted, created_at")
      .eq("conversation_id", conversationId)
      .eq("user_deleted", false)
      .order("created_at", { ascending: false })
      .limit(12),
    customerId
      ? supabase
          .from("roles")
          .select("user_name")
          .eq("user_id", customerId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("services")
      .select("service_name, price, category")
      .eq("project_id", project.id)
      .limit(15),
  ]);

  if (messagesRes.error) {
    return NextResponse.json(
      { error: "Could not read conversation history." },
      { status: 500 },
    );
  }

  const recentMessages = messagesRes.data ?? [];
  const targetMessage = recentMessages.find((m) => m.id === messageId);
  if (!targetMessage) {
    return NextResponse.json({ skipped: true, reason: "Message not found." });
  }

  // Only analyze genuine incoming customer messages (never own replies, blanks, or system announcements)
  if (
    targetMessage.sender_id === user.id ||
    isBlankOrSystemOnlyMessage(
      targetMessage.content,
      targetMessage.attachments,
      targetMessage.sender_id,
    )
  ) {
    return NextResponse.json({ skipped: true, reason: "Not an incoming customer message." });
  }

  // Skip if the business owner has already replied after this message
  const targetTime = new Date(targetMessage.created_at).getTime();
  const alreadyAnswered = recentMessages.some(
    (m) =>
      m.sender_id === user.id &&
      new Date(m.created_at).getTime() > targetTime,
  );
  if (alreadyAnswered) {
    return NextResponse.json({ skipped: true, reason: "Already answered." });
  }

  // Count consecutive unanswered follow-ups from this customer
  let followUpCount = 0;
  for (const m of recentMessages) {
    if (m.sender_id === user.id) break;
    followUpCount += 1;
  }

  const customerName = customerRes.data?.user_name?.trim() || "Customer";
  const preview = previewMessageText(targetMessage.content, targetMessage.attachments);

  if (!hasChatGeminiConfig()) {
    return NextResponse.json(
      { error: "BuzAid ai is missing GERMINI_API_KEY on the server." },
      { status: 503 },
    );
  }

  const transcript = [...recentMessages]
    .reverse()
    .map((msg) => {
      const role = msg.sender_id === user.id ? "Business" : "Customer";
      const text =
        msg.content?.trim() ||
        (Array.isArray(msg.attachments) && msg.attachments.length > 0
          ? "[Attachment]"
          : "[Empty]");
      return `[${msg.created_at}] ${role}: ${text}`;
    })
    .join("\n");

  const businessContext = formatBusinessContext(project, servicesRes.data ?? []);

  const systemInstruction = `You are BuzAid AI evaluating a single incoming customer message for a local business.
Use conversation history and real business details to classify priority:
- "high": complaints, serious service problems, important unresolved payment issues, repeated unanswered follow-ups, or urgent matters affecting an active visit.
- "normal": price inquiries, opening-hour questions, availability questions, booking or general service requests needing a reply.
- "low": simple greetings, ordinary acknowledgements ("ok", "thanks"), queue cancellation notices, or messages needing no reply.

Rules:
- When needsReply is true, write a warm, concise draft reply (1-3 sentences) grounded strictly in the provided Business details. Never invent prices, hours, or promises.
- Never claim a reply has been sent automatically.`;

  const prompt = `Business details:
${businessContext}

Consecutive unanswered customer messages: ${followUpCount}.

Recent conversation (oldest to newest):
${transcript}

Evaluate the latest customer message: "${targetMessage.content?.trim() || "[Attachment]"}"`;

  try {
    const { value: interaction } = await runWithChatGerminiFailover({
      feature: "message_alert",
      timeoutMs: 12_000,
      operation: (client) =>
        client.interactions.create({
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
                category: { type: "string" },
                reason: { type: "string" },
                suggestedReply: { type: "string" },
              },
              required: ["priority", "needsReply", "category", "reason"],
            },
          },
        }),
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error("Empty analysis output.");
    }

    const parsed = JSON.parse(rawText) as {
      priority?: unknown;
      needsReply?: unknown;
      category?: unknown;
      reason?: unknown;
      suggestedReply?: unknown;
    };

    const priority = normalizePriority(parsed.priority);
    const needsReply =
      typeof parsed.needsReply === "boolean"
        ? parsed.needsReply
        : priority !== "low";
    const category =
      typeof parsed.category === "string" && parsed.category.trim()
        ? parsed.category.trim().slice(0, 40)
        : "Customer message";
    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim()
        ? parsed.reason.trim().slice(0, 140)
        : "";
    const suggestedReply =
      needsReply &&
      typeof parsed.suggestedReply === "string" &&
      parsed.suggestedReply.trim()
        ? parsed.suggestedReply.trim().slice(0, 1200)
        : null;

    const result: CachedAlertResult = {
      messageId,
      conversationId,
      customerName,
      preview,
      createdAt: targetMessage.created_at,
      priority,
      needsReply,
      category,
      reason,
      suggestedReply,
      analyzedAt: Date.now(),
    };

    storeCache(cacheKey, result);
    return NextResponse.json(result);
  } catch (error) {
    const mapped = mapGeminiError(error);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
