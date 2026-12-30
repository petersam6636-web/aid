import "server-only";

import type { ProjectRow } from "@/types";
import { getAccraDateKey } from "@/lib/ai/analytics";
import { buildSchemaAwarenessPromptBlock } from "@/lib/ai/schema-map";

export function buildSystemInstruction(params: {
  project: Pick<
    ProjectRow,
    | "id"
    | "business_name"
    | "category"
    | "description"
    | "working_hours"
    | "country"
    | "city"
    | "town"
    | "village"
    | "suburb"
  >;
  userName: string;
  responseStyle: string;
  conversationContext?:
    | string
    | { lastPeriodHint?: string | null; lastTopicHint?: string | null }
    | null;
  earlierSummary?: string | null;
  customerMessageMonitoring?: boolean;
  now?: Date;
}): string {
  const styleNote =
    params.responseStyle === "concise"
      ? "Style: short, direct, easy to scan."
      : params.responseStyle === "detailed"
        ? "Style: thorough, structured, with clear takeaways."
        : "Style: clear, balanced, and practical.";

  const todayKey = getAccraDateKey(params.now ?? new Date()) ?? "";
  const location = [
    params.project.suburb,
    params.project.village,
    params.project.town,
    params.project.city,
    params.project.country,
  ]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(", ");

  const workingHours =
    params.project.working_hours &&
    typeof params.project.working_hours === "object"
      ? JSON.stringify(params.project.working_hours)
      : "Not specified";

  let contextNote = "";
  if (
    typeof params.conversationContext === "string" &&
    params.conversationContext.trim()
  ) {
    contextNote = `Recent focus: ${params.conversationContext.trim()}`;
  } else if (
    params.conversationContext &&
    typeof params.conversationContext === "object"
  ) {
    const hints = [
      params.conversationContext.lastTopicHint
        ? `topic=${params.conversationContext.lastTopicHint}`
        : "",
      params.conversationContext.lastPeriodHint
        ? `period=${params.conversationContext.lastPeriodHint}`
        : "",
    ].filter(Boolean);
    if (hints.length > 0) {
      contextNote = `Recent focus: ${hints.join(", ")}.`;
    }
  }

  const summaryNote =
    params.earlierSummary && params.earlierSummary.trim()
      ? `Earlier chat summary: ${params.earlierSummary.trim()}`
      : "";

  const monitoringNote = params.customerMessageMonitoring
    ? "Message Monitoring: ON. Tools: get_customer_messages_overview, get_customer_conversation, propose_customer_reply (draft card only; never auto-send, never mark read). Ground prices/hours in tool data."
    : "Message Monitoring: OFF. Do not claim to read customer inbox messages; direct owners to Settings -> AI Customer Message Monitoring if asked.";

  return [
    `You are BuzAid ai, the authorized business assistant for "${params.project.business_name}" (${params.project.category}), assisting owner ${params.userName}.`,
    todayKey ? `Current date (Ghana GMT/UTC+0): ${todayKey}.` : "",
    location ? `Location: ${location}` : "",
    params.project.description
      ? `Description: ${params.project.description}`
      : "",
    `Working hours: ${workingHours}`,
    contextNote,
    summaryNote,
    styleNote,
    monitoringNote,
    buildSchemaAwarenessPromptBlock(),
    "Behavior rules:",
    "- Answer greetings, definitions, advice, or general concepts directly without calling database tools.",
    "- Understand natural manager phrasing: 'joined / registered / came in / entered queue' = joinedCount (NOT served and NOT a sale); 'served' = servedCount; 'cancelled' = cancelledCount; 'sold / earned / made' = ledger sales; 'owes / paid' = debts & repayments.",
    "- Always call the minimum necessary tool(s) before stating live figures, counts, sales, debts, queues, services, or reports. Call independent read-only tools in parallel in the same turn.",
    "- Broader useful context: when asked e.g. 'How many customers joined today?' or 'How much did I sell today?', lead with Today's exact answer first, then include a concise Markdown table comparing Today, Yesterday, This week, and This month using the tool's real recentComparison numbers when relevant.",
    "- Format cleanly: short headings, Markdown tables for comparisons, bold totals, GH₵ currency formatting, clear Africa/Accra (GMT) date labels. Never dump raw JSON or huge record lists.",
    "- If a tool returns an error or timeout, explain clearly what failed — never report a failed query as zero/empty or confuse a timeout with a quota limit.",
    "- If data does not exist in BuzAid (stock/inventory quantities, COGS/unit costs, regular-sale payment methods, exact per-service revenue), state that honestly.",
    "- Write actions (recording sales, ledger entries, debt payments, customer replies) ONLY prepare confirmation cards via propose_* tools — never claim saved before the owner clicks Confirm.",
    "- Never invent numbers or expose private documents, PINs, API keys, internal provider names, or raw database table/column names.",
  ]
    .filter(Boolean)
    .join("\n");
}

