import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import {
  formatBusinessContext,
  getGeminiClient,
  getGeminiModelName,
  hasGeminiConfig,
  mapGeminiError,
  normalizePriority,
  previewMessageText,
  verifyAuthenticatedBusinessOwner,
} from "@/lib/ai/gemini-server";
import type {
  AISummaryResponse,
  UnansweredConversationItem,
} from "@/lib/ai/types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  if (!hasSupabaseConfig()) {
    return NextResponse.json(
      { error: "Supabase is not configured on this server." },
      { status: 503 },
    );
  }

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return NextResponse.json(
      { error: "A valid JSON request body is required." },
      { status: 400 },
    );
  }
  const payload = isRecord(body) ? body : {};
  const query =
    typeof payload.query === "string" && payload.query.trim()
      ? payload.query.trim().slice(0, 400)
      : null;
  const mode = payload.mode === "reminders" ? "reminders" : "summary";
  const minWaitingMinutes =
    typeof payload.minWaitingMinutes === "number" &&
    Number.isFinite(payload.minWaitingMinutes)
      ? Math.max(0, Math.min(payload.minWaitingMinutes, 1440))
      : 0;

  const supabase = await createClient();
  const auth = await verifyAuthenticatedBusinessOwner(supabase);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { userId, project } = auth;

  // Fetch all conversations for this business project where the owner is a member
  const { data: ownerMemberships, error: membershipError } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("project_id", project.id)
    .eq("user_id", userId)
    .limit(40);

  if (membershipError) {
    return NextResponse.json(
      { error: "Could not load your business conversations." },
      { status: 500 },
    );
  }

  const conversationIds = [
    ...new Set(
      (ownerMemberships ?? [])
        .map((row) => row.conversation_id)
        .filter((id): id is string => Boolean(id) && id !== "announcement"),
    ),
  ];

  const emptyResponse: AISummaryResponse = {
    headline: "All caught up",
    answer:
      "You have no customer conversations waiting for a reply right now.",
    keyTakeaways: [],
    counts: {
      high: 0,
      normal: 0,
      low: 0,
      awaitingReply: 0,
      unread: 0,
      readUnanswered: 0,
      followUps: 0,
    },
    items: [],
    generatedAt: new Date().toISOString(),
    query,
  };

  if (conversationIds.length === 0) {
    return NextResponse.json(emptyResponse);
  }

  const [{ data: allMembers }, { data: messagesData, error: messagesError }, { data: servicesData }] =
    await Promise.all([
      supabase
        .from("conversation_members")
        .select("conversation_id,user_id")
        .eq("project_id", project.id)
        .in("conversation_id", conversationIds),
      supabase
        .from("messages")
        .select("id,conversation_id,sender_id,content,is_read,attachments,user_deleted,created_at")
        .in("conversation_id", conversationIds)
        .eq("user_deleted", false)
        .order("created_at", { ascending: false })
        .limit(400),
      supabase
        .from("services")
        .select("service_name,price,category")
        .eq("project_id", project.id)
        .limit(15),
    ]);

  if (messagesError) {
    return NextResponse.json(
      { error: "Could not load recent customer messages." },
      { status: 500 },
    );
  }

  // Group customer user IDs by conversation
  const customerIdByConversation = new Map<string, string>();
  const customerIds = new Set<string>();
  for (const row of allMembers ?? []) {
    if (row.user_id !== userId) {
      customerIdByConversation.set(row.conversation_id, row.user_id);
      customerIds.add(row.user_id);
    }
  }

  const { data: roleRows } =
    customerIds.size > 0
      ? await supabase
          .from("roles")
          .select("user_id,user_name,photo")
          .in("user_id", [...customerIds])
      : { data: [] };

  const profileByUser = new Map(
    (roleRows ?? []).map((row) => [
      row.user_id,
      { name: row.user_name?.trim() || "Customer", photo: row.photo ?? null },
    ]),
  );

  // Group messages chronologically per conversation
  const messagesByConv = new Map<
    string,
    Array<NonNullable<typeof messagesData>[number]>
  >();
  for (const msg of messagesData ?? []) {
    const list = messagesByConv.get(msg.conversation_id) ?? [];
    list.push(msg);
    messagesByConv.set(msg.conversation_id, list);
  }

  const nowMs = Date.now();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayMs = startOfToday.getTime();

  type ThreadDigest = {
    conversationId: string;
    customerId: string;
    customerName: string;
    customerPhoto: string | null;
    lastMessage: string;
    lastMessageAt: string;
    latestMessageId: string;
    unreadCount: number;
    isReadButUnanswered: boolean;
    isFollowUp: boolean;
    followUpCount: number;
    waitingMinutes: number;
    awaitingReply: boolean;
    isToday: boolean;
    transcript: string;
  };

  const digests: ThreadDigest[] = [];
  for (const convId of conversationIds) {
    const rows = messagesByConv.get(convId);
    if (!rows || rows.length === 0) continue;
    const chronological = [...rows]
      .sort(
        (left, right) =>
          new Date(left.created_at).getTime() -
          new Date(right.created_at).getTime(),
      )
      .slice(-10);
    const latest = chronological.at(-1)!;
    const customerId = customerIdByConversation.get(convId) ?? "";
    const profile = profileByUser.get(customerId) ?? {
      name: "Customer",
      photo: null,
    };

    const unreadCount = chronological.filter(
      (msg) => msg.sender_id !== userId && msg.is_read !== true,
    ).length;

    let followUpCount = 0;
    let oldestUnansweredAt = latest.created_at;
    for (let i = chronological.length - 1; i >= 0; i -= 1) {
      if (chronological[i].sender_id === userId) break;
      followUpCount += 1;
      oldestUnansweredAt = chronological[i].created_at;
    }

    const awaitingReply = followUpCount > 0;
    const isReadButUnanswered = awaitingReply && unreadCount === 0;
    const isFollowUp = followUpCount >= 2;
    const waitingMs = Math.max(0, nowMs - new Date(oldestUnansweredAt).getTime());
    const waitingMinutes = Math.round(waitingMs / 60_000);
    const isToday = new Date(latest.created_at).getTime() >= startOfTodayMs;

    const transcript = chronological
      .slice(-6)
      .map((msg) => {
        const speaker = msg.sender_id === userId ? "Business" : "Customer";
        const preview = previewMessageText(msg.content, msg.attachments) || "[Empty]";
        return `${speaker} (${msg.is_read ? "read" : "unread"}): ${preview}`;
      })
      .join(" | ");

    digests.push({
      conversationId: convId,
      customerId,
      customerName: profile.name,
      customerPhoto: profile.photo,
      lastMessage: previewMessageText(latest.content, latest.attachments) || "New message",
      lastMessageAt: latest.created_at,
      latestMessageId: latest.id,
      unreadCount,
      isReadButUnanswered,
      isFollowUp,
      followUpCount,
      waitingMinutes,
      awaitingReply,
      isToday,
      transcript,
    });
  }

  const targetDigests =
    mode === "reminders"
      ? digests.filter(
          (digest) =>
            digest.awaitingReply && digest.waitingMinutes >= minWaitingMinutes,
        )
      : digests
          .sort(
            (left, right) =>
              new Date(right.lastMessageAt).getTime() -
              new Date(left.lastMessageAt).getTime(),
          )
          .slice(0, 20);

  if (targetDigests.length === 0) {
    return NextResponse.json(emptyResponse);
  }

  const baseCounts = {
    unread: digests.filter((d) => d.unreadCount > 0).length,
    readUnanswered: digests.filter((d) => d.isReadButUnanswered).length,
    followUps: digests.filter((d) => d.isFollowUp).length,
    awaitingReply: digests.filter((d) => d.awaitingReply).length,
  };

  if (!hasGeminiConfig()) {
    return NextResponse.json(
      {
        error:
          "BuzAid AI is not configured yet. Add GERMINI_API_KEY in Settings > Secrets to generate AI summaries.",
      },
      { status: 503 },
    );
  }

  const digestBlock = targetDigests
    .map(
      (digest) =>
        `ID: ${digest.conversationId}
Customer: ${digest.customerName}
AwaitingReply: ${digest.awaitingReply ? "yes" : "no"} | UnreadCount: ${digest.unreadCount} | ReadButUnanswered: ${digest.isReadButUnanswered ? "yes" : "no"} | FollowUps: ${digest.followUpCount} | WaitingMinutes: ${digest.waitingMinutes} | Today: ${digest.isToday ? "yes" : "no"}
RecentMessages: ${digest.transcript}`,
    )
    .join("\n---\n");

  const businessContext = formatBusinessContext(project, servicesData ?? []);
  const question =
    query ||
    (mode === "reminders"
      ? "Identify which unanswered customer conversations deserve a reminder now."
      : "Summarize which customer conversations need my attention right now.");

  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: getGeminiModelName(),
      input: `Business details:\n${businessContext}\n\nManager question: "${question}"\n\nCustomer conversations:\n${digestBlock}`,
      system_instruction: `You are BuzAid AI, a helpful customer-communication assistant for a business manager.
Classify each conversation accurately using meaning and context:
- "high": complaints, serious service problems, urgent payment/transaction issues, repeated follow-ups without reply, or urgent active-customer issues.
- "normal": ordinary service, price, hours, or availability inquiries needing a reply.
- "low": greetings, acknowledgements, already answered threads, or routine notes needing no reply.

Write a crisp, clear answer addressing the manager's question directly. Provide 2-4 brief keyTakeaways and include classified entries for each relevant conversation (only omit clearly irrelevant answered threads if the manager specifically asked for unanswered/important/complaints). For awaitingReply conversations, include a short helpful suggestedReply draft (never sent automatically). Never invent facts not in the transcripts or business details.`,
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            headline: { type: "string" },
            answer: { type: "string" },
            keyTakeaways: {
              type: "array",
              items: { type: "string" },
            },
            conversations: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  conversationId: { type: "string" },
                  priority: { type: "string", enum: ["high", "normal", "low"] },
                  category: { type: "string" },
                  reason: { type: "string" },
                  suggestedReply: { type: "string" },
                },
                required: ["conversationId", "priority", "category", "reason"],
              },
            },
          },
          required: ["headline", "answer", "keyTakeaways", "conversations"],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error("Empty response from Gemini API.");
    }

    const parsed = JSON.parse(rawText) as {
      headline?: unknown;
      answer?: unknown;
      keyTakeaways?: unknown;
      conversations?: unknown;
    };

    const digestById = new Map(targetDigests.map((d) => [d.conversationId, d]));
    const aiRows = Array.isArray(parsed.conversations)
      ? parsed.conversations
      : [];

    const priorityRank = { high: 0, normal: 1, low: 2 };
    const items: UnansweredConversationItem[] = [];
    const seen = new Set<string>();

    for (const rawItem of aiRows) {
      if (!isRecord(rawItem)) continue;
      const convId =
        typeof rawItem.conversationId === "string"
          ? rawItem.conversationId
          : "";
      const digest = digestById.get(convId);
      if (!digest || seen.has(convId)) continue;
      seen.add(convId);

      const priority = normalizePriority(rawItem.priority);
      const status = !digest.awaitingReply
        ? "answered"
        : digest.isFollowUp
          ? "follow_up"
          : digest.isReadButUnanswered
            ? "read_unanswered"
            : "unread";

      items.push({
        conversationId: digest.conversationId,
        customerId: digest.customerId,
        customerName: digest.customerName,
        customerPhoto: digest.customerPhoto,
        lastMessage: digest.lastMessage,
        lastMessageAt: digest.lastMessageAt,
        unreadCount: digest.unreadCount,
        isReadButUnanswered: digest.isReadButUnanswered,
        isFollowUp: digest.isFollowUp,
        followUpCount: digest.followUpCount,
        waitingMinutes: digest.waitingMinutes,
        priority,
        category:
          typeof rawItem.category === "string" && rawItem.category.trim()
            ? rawItem.category.trim()
            : priority === "high"
              ? "Needs attention"
              : "Customer inquiry",
        reason:
          typeof rawItem.reason === "string" && rawItem.reason.trim()
            ? rawItem.reason.trim()
            : "Waiting for your review.",
        suggestedReply:
          digest.awaitingReply &&
          typeof rawItem.suggestedReply === "string" &&
          rawItem.suggestedReply.trim()
            ? rawItem.suggestedReply.trim()
            : null,
        latestMessageId: digest.latestMessageId,
        status,
      });
    }

    items.sort((left, right) => {
      const rankDiff = priorityRank[left.priority] - priorityRank[right.priority];
      if (rankDiff !== 0) return rankDiff;
      return right.waitingMinutes - left.waitingMinutes;
    });

    const response: AISummaryResponse = {
      headline:
        typeof parsed.headline === "string" && parsed.headline.trim()
          ? parsed.headline.trim()
          : "Customer inbox summary",
      answer:
        typeof parsed.answer === "string" && parsed.answer.trim()
          ? parsed.answer.trim()
          : "Here is what needs your attention.",
      keyTakeaways: Array.isArray(parsed.keyTakeaways)
        ? parsed.keyTakeaways
            .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            .slice(0, 5)
        : [],
      counts: {
        high: items.filter((i) => i.priority === "high").length,
        normal: items.filter((i) => i.priority === "normal").length,
        low: items.filter((i) => i.priority === "low").length,
        awaitingReply: baseCounts.awaitingReply,
        unread: baseCounts.unread,
        readUnanswered: baseCounts.readUnanswered,
        followUps: baseCounts.followUps,
      },
      items,
      generatedAt: new Date().toISOString(),
      query,
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error("BuzAid AI inbox-summary error:", error);
    const mapped = mapGeminiError(error);
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status },
    );
  }
}
