import "server-only";

import type { ProjectRow } from "@/types";
import { getAccraDateKey } from "@/lib/ai/analytics";
import { buildCreatorKnowledgePromptBlock } from "@/lib/ai/creator-profile";
import {
  BUZAID_FEATURE_GUIDE,
  buildSchemaAwarenessPromptBlock,
} from "@/lib/ai/schema-map";

const CACHED_FEATURE_GUIDE_BLOCK = `BUZAID APPLICATION GUIDE (use ONLY these real screens & capabilities):\n${BUZAID_FEATURE_GUIDE.map((f) => `- ${f.area} (${f.route}): ${f.howItWorks}`).join("\n")}`;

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
  prefetchedContext?: string | null;
  answerDirective?: string | null;
  compactMode?: boolean;
  includeFeatureGuide?: boolean;
  includeCreatorProfile?: boolean;
  now?: Date;
}): string {
  const todayKey = getAccraDateKey(params.now ?? new Date()) ?? "";
  const styleNote =
    params.responseStyle === "concise"
      ? "Style: short, direct."
      : params.responseStyle === "detailed"
        ? "Style: thorough, structured."
        : "Style: clear, practical.";

  const directiveNote =
    params.answerDirective && params.answerDirective.trim()
      ? `Plan: ${params.answerDirective.trim()}`
      : "";

  const prefetchedNote =
    params.prefetchedContext && params.prefetchedContext.trim()
      ? `LIVE DATA (exact verified results for this question — use ONLY these numbers, never invent missing fields):\n${params.prefetchedContext.trim()}`
      : "";

  // Ultra-fast lean prompt for single-pass prefetched lookups, creator questions, app help, and greetings
  if (params.compactMode) {
    const featureGuideBlock = params.includeFeatureGuide
      ? CACHED_FEATURE_GUIDE_BLOCK
      : "";
    const shouldIncludeCreator =
      params.includeCreatorProfile ?? !params.prefetchedContext;
    return [
      `You are BuzAid ai for "${params.project.business_name}" (${params.project.category}), helping ${params.userName}.`,
      todayKey ? `Date (Ghana GMT): ${todayKey}.` : "",
      styleNote,
      shouldIncludeCreator ? buildCreatorKnowledgePromptBlock() : "",
      featureGuideBlock,
      "Rules: Answer ONLY what was asked using GH₵ formatting and clean Markdown (short sentence for single numbers, table for comparisons/lists, headings for reports). Never invent figures, never reveal internal tech/API/database details, and if live data contains an error explain it plainly.",
      directiveNote,
      prefetchedNote,
    ]
      .filter(Boolean)
      .join("\n");
  }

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
    buildCreatorKnowledgePromptBlock(),
    buildSchemaAwarenessPromptBlock(),
    "Behavior rules:",
    "- Manager's exact intention comes first: answer ONLY what was asked for the exact requested period. Do NOT add yesterday, this week, or this month unless explicitly requested or asked for a business report/comparison.",
    "- Answer greetings, definitions, advice, or general concepts directly without calling database tools.",
    "- Understand natural manager phrasing: 'joined / registered / came in / entered queue' = joinedCount (NOT served and NOT a sale); 'served' = servedCount; 'cancelled' = cancelledCount; 'sold / earned / made' = ledger sales; 'owes / paid' = debts & repayments.",
    "- Always call the minimum necessary tool(s) before stating live figures, counts, sales, debts, queues, services, or reports (unless LIVE DATA is already provided above). Call independent read-only tools in parallel in the same turn.",
    "- Format cleanly and concisely: direct 1-2 sentence answer for simple lookups (e.g. 'Your sales today total GH₵X across Y sales.'), clean Markdown tables for comparisons/debt lists, structured headings and totals for explicit business reports. Use GH₵ and Africa/Accra (GMT) date labels. Never dump raw JSON.",
    "- If a tool returns an error or timeout, explain clearly what failed — never report a failed query as zero/empty or confuse a timeout with a quota limit.",
    "- If data does not exist in BuzAid (stock/inventory quantities, COGS/unit costs, regular-sale payment methods, exact per-service revenue), state that honestly.",
    "- Write actions (recording sales, ledger entries, debt payments, customer replies) ONLY prepare confirmation cards via propose_* tools — never claim saved before the owner clicks Confirm.",
    "- Never invent numbers or expose private documents, PINs, API keys, internal provider names, or raw database table/column names.",
    directiveNote,
    prefetchedNote,
  ]
    .filter(Boolean)
    .join("\n");
}

