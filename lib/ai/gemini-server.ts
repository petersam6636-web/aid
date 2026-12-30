import "server-only";

import type { GoogleGenAI } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, ProjectRow } from "@/types";
import {
  classifyGerminiError,
  extractSafeProviderErrorDetails,
  getGerminiManager,
  GerminiPoolError,
  type GerminiAttemptEvent,
  type GerminiErrorCategory,
  type GerminiFeature,
  type GerminiFailoverMeta,
  type GerminiKeyId,
  type SafeProviderErrorDetails,
} from "@/lib/ai/germini-manager";

export type MessagePriority = "high" | "normal" | "low";

const AI_MODEL = "gemini-helium";

export function hasGeminiConfig(): boolean {
  return getGerminiManager().hasConfiguredKeys();
}

export function getConfiguredGerminiKeyCount(): number {
  return getGerminiManager().getConfiguredKeyCount();
}

export function getGeminiClient(): GoogleGenAI {
  const client = getGerminiManager().getPreferredClient();
  if (!client) {
    throw new Error(
      "BuzAid AI is not configured yet. Add GERMINI_API_KEY on the server to enable AI analysis.",
    );
  }
  return client;
}

export async function runWithGerminiFailover<T>(options: {
  feature: GerminiFeature;
  timeoutMs?: number;
  deadlineAtMs?: number;
  maxAttempts?: number;
  pinnedKeyId?: GerminiKeyId;
  signal?: AbortSignal;
  canFailover?: () => boolean;
  onAttemptEvent?: (event: GerminiAttemptEvent) => void;
  operation: (
    client: GoogleGenAI,
    context: { keyId: string; attempt: number; signal: AbortSignal },
  ) => Promise<T>;
}): Promise<{ value: T; meta: GerminiFailoverMeta }> {
  return getGerminiManager().runWithFailover(options);
}

export function getGeminiModelName(): string {
  return AI_MODEL;
}

export function normalizePriority(value: unknown): MessagePriority {
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "high") return "high";
    if (lower === "low") return "low";
  }
  return "normal";
}

export function getSafeGerminiErrorDetails(error: unknown): SafeProviderErrorDetails {
  return extractSafeProviderErrorDetails(error);
}

export function mapGeminiError(error: unknown): {
  status: number;
  message: string;
  category: GerminiErrorCategory;
  retryable: boolean;
} {
  if (error instanceof GerminiPoolError) {
    return {
      status: error.httpStatus,
      message: error.userMessage,
      category: error.category,
      retryable:
        error.category !== "invalid_request" &&
        error.category !== "not_configured" &&
        error.category !== "app_error",
    };
  }
  const classified = classifyGerminiError(error);
  return {
    status: classified.httpStatus,
    message: classified.userMessage,
    category: classified.category,
    retryable:
      classified.category !== "invalid_request" &&
      classified.category !== "not_configured" &&
      classified.category !== "app_error",
  };
}

export function previewMessageText(
  content: string | null | undefined,
  attachments: unknown,
): string {
  const text = typeof content === "string" ? content.trim() : "";
  if (text) {
    return text.length > 140 ? `${text.slice(0, 137)}...` : text;
  }
  if (Array.isArray(attachments) && attachments.length > 0) {
    return "Sent an attachment";
  }
  return "";
}

/**
 * Only skips truly empty/system-generated payloads so genuine customer
 * messages (even those mentioning queues) are still analyzed by meaning.
 */
export function isBlankOrSystemOnlyMessage(
  content: string | null | undefined,
  attachments: unknown,
  senderId: string | null | undefined,
): boolean {
  if (!senderId || senderId === "announcement") return true;
  const text = typeof content === "string" ? content.trim() : "";
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  if (!text && !hasAttachments) return true;
  return false;
}

export async function verifyAuthenticatedBusinessOwner(
  supabase: SupabaseClient<Database>,
): Promise<
  | {
      ok: true;
      userId: string;
      project: Pick<
        ProjectRow,
        "id" | "business_name" | "category" | "description" | "working_hours"
      >;
    }
  | { ok: false; status: number; message: string }
> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { ok: false, status: 401, message: "Please sign in to continue." };
  }

  const { data: roleRow, error: roleError } = await supabase
    .from("roles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  if (roleError) {
    return {
      ok: false,
      status: 500,
      message: "Could not verify your account permissions.",
    };
  }
  if (roleRow?.role !== "user") {
    return {
      ok: false,
      status: 403,
      message: "BuzAid AI monitoring is only available for business managers.",
    };
  }

  const { data: project, error: projectError } = await supabase
    .from("project")
    .select("id,business_name,category,description,working_hours")
    .eq("user_id", user.id)
    .maybeSingle();
  if (projectError) {
    return {
      ok: false,
      status: 500,
      message: "Could not load your business details.",
    };
  }
  if (!project) {
    return {
      ok: false,
      status: 404,
      message: "No business profile was found for this account.",
    };
  }

  return { ok: true, userId: user.id, project };
}

export function formatBusinessContext(
  project: Pick<
    ProjectRow,
    "business_name" | "category" | "description" | "working_hours"
  >,
  services: Array<{ service_name: string; price: number | null; category: string }>,
): string {
  const serviceLines = services
    .slice(0, 15)
    .map((service) => {
      const priceText =
        typeof service.price === "number" ? ` (price: ${service.price})` : "";
      return `- ${service.service_name}${priceText}`;
    })
    .join("\n");

  const workingHours =
    project.working_hours && typeof project.working_hours === "object"
      ? JSON.stringify(project.working_hours)
      : "Not specified";

  return [
    `Business Name: ${project.business_name}`,
    `Category: ${project.category}`,
    project.description ? `Description: ${project.description}` : "",
    `Working Hours: ${workingHours}`,
    serviceLines ? `Services:\n${serviceLines}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function isGeminiConfigured(): boolean {
  return hasGeminiConfig();
}

export function getDefaultGeminiModel(): string {
  return getGeminiModelName();
}

export function getFriendlyGeminiError(error: unknown): {
  status: number;
  message: string;
  category: GerminiErrorCategory;
  retryable: boolean;
} {
  return mapGeminiError(error);
}

export function recordGerminiStreamTelemetry(sample: {
  ttftMs?: number;
  toolMs?: number;
  failoverMs?: number;
  streamed?: boolean;
}): void {
  getGerminiManager().recordStreamTelemetry(sample);
}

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
    `You are BuzAid AI for ${params.project.business_name} (${params.project.category}), assisting ${params.userName}.`,
    params.project.description ? `Description: ${params.project.description}` : "",
    `Hours: ${workingHours}`,
    contextNote,
    summaryNote,
    styleNote,
    monitoringNote,
    "Rules: Use tools for live figures (Ghana GMT/UTC+0, GH₵). Never invent numbers, profit/COGS, or inventory. Modifying actions always require confirmation cards.",
  ]
    .filter(Boolean)
    .join("\n");
}
