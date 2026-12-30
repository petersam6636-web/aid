import "server-only";

import { GoogleGenAI } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, ProjectRow } from "@/types";

export type MessagePriority = "high" | "normal" | "low";

const AI_MODEL = "gemini-helium";

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

export function hasGeminiConfig(): boolean {
  return Boolean(process.env.GERMINI_API_KEY?.trim());
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GERMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "BuzAid AI is not configured yet. Add GERMINI_API_KEY on the server to enable AI analysis.",
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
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

export function mapGeminiError(error: unknown): {
  status: number;
  message: string;
} {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const upper = raw.toUpperCase();

  if (upper.includes("API_KEY_INVALID") || upper.includes("PERMISSION_DENIED") || upper.includes("403")) {
    return {
      status: 503,
      message:
        "BuzAid AI could not authenticate. Check your GERMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (upper.includes("RESOURCE_EXHAUSTED") || upper.includes("429")) {
    return {
      status: 429,
      message:
        "BuzAid AI reached its usage limit right now. Please try again in a moment.",
    };
  }
  if (upper.includes("GERMINI_API_KEY") || upper.includes("GEMINI_API_KEY") || upper.includes("NOT CONFIGURED")) {
    return {
      status: 503,
      message:
        "BuzAid AI is not configured yet. Add GERMINI_API_KEY in Settings > Secrets.",
    };
  }
  return {
    status: 502,
    message: "BuzAid AI could not complete the analysis right now. Please try again.",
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
} {
  return mapGeminiError(error);
}

export function buildSystemInstruction(params: {
  project: Pick<
    ProjectRow,
    "id" | "business_name" | "category" | "description" | "working_hours"
  >;
  userName: string;
  responseStyle: string;
  conversationContext?: unknown;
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

  const contextNote =
    params.conversationContext && typeof params.conversationContext === "string"
      ? `Recent conversation focus: ${params.conversationContext}`
      : "";

  const monitoringNote = params.customerMessageMonitoring
    ? [
        "Customer Message Monitoring is ENABLED for this business.",
        "You can check unread messages, conversations awaiting a reply, customer complaints, summarize customer conversations, and prepare draft customer replies using:",
        "- get_customer_messages_overview",
        "- get_customer_conversation",
        "- propose_customer_reply (ALWAYS prepares a draft confirmation card; NEVER claim a message was sent automatically).",
        "When drafting a customer reply, ground prices, services, and working hours strictly in actual business data returned by tools. Never invent prices or promises.",
        "When prioritizing customer messages: high = complaints, serious service issues, urgent payment problems, repeated unanswered follow-ups; normal = price/hours/availability/general inquiries; low = simple greetings, acknowledgements, or already-answered notes. Never mark messages as read.",
      ].join("\n")
    : "Customer Message Monitoring is currently DISABLED. Do not claim to monitor or read customer inbox messages. If the owner asks about customer inbox monitoring, politely direct them to enable 'AI Customer Message Monitoring' in Settings.";

  return [
    `You are BuzAid AI, the single central business management assistant for ${params.project.business_name} (${params.project.category}).`,
    `You are assisting ${params.userName}.`,
    params.project.description ? `Business description: ${params.project.description}` : "",
    `Working hours: ${workingHours}`,
    contextNote,
    styleNote,
    monitoringNote,
    "Use available tools to look up real business records before answering numeric or status questions. Never invent financial figures, customer counts, or inventory values. Always ask for confirmation before performing destructive or modifying actions.",
  ]
    .filter(Boolean)
    .join("\n");
}

