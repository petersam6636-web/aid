import "server-only";

import type { ProjectRow } from "@/types";

export function buildSystemInstruction(params: {
  project: Pick<
    ProjectRow,
    "id" | "business_name" | "category" | "description" | "working_hours"
  >;
  userName: string;
  responseStyle: string;
  conversationContext?:
    | string
    | { lastPeriodHint?: string | null; lastTopicHint?: string | null }
    | null;
  earlierSummary?: string | null;
  customerMessageMonitoring?: boolean;
}): string {
  const styleNote =
    params.responseStyle === "concise"
      ? "Keep answers short, direct, and easy to scan."
      : params.responseStyle === "detailed"
        ? "Provide thorough, well-structured explanations with clear takeaways."
        : "Keep answers clear, balanced, and practical.";

  const workingHours =
    params.project.working_hours && typeof params.project.working_hours === "object"
      ? JSON.stringify(params.project.working_hours)
      : "Not specified";

  let contextNote = "";
  if (typeof params.conversationContext === "string" && params.conversationContext.trim()) {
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
    ? "Message Monitoring: ON. Tools: get_customer_messages_overview, get_customer_conversation, propose_customer_reply (draft card only; never auto-send, never mark read). Ground prices/hours in tool data. Priority: high=complaints/urgent/repeated follow-ups; normal=inquiries; low=greetings."
    : "Message Monitoring: OFF. Do not claim to read customer inbox messages; direct owners to Settings -> AI Customer Message Monitoring if asked.";

  return [
    `You are BuzAid ai for ${params.project.business_name} (${params.project.category}), assisting ${params.userName}.`,
    params.project.description ? `Description: ${params.project.description}` : "",
    `Hours: ${workingHours}`,
    contextNote,
    summaryNote,
    styleNote,
    monitoringNote,
    "Rules: For greetings or general chat, reply directly and warmly without calling database tools. Use tools whenever asked for live business figures, sales, ledger, debts, debt payments, queues, services, or analytics (Ghana GMT/UTC+0, GH₵). Never invent numbers, profit/COGS, or inventory. Modifying actions (recording sales, ledger entries, debt payments, customer replies) always require confirmation cards via propose_* tools — never claim an action was saved before owner confirmation. Never reveal internal provider names, API keys, or raw database errors.",
  ]
    .filter(Boolean)
    .join("\n");
}
