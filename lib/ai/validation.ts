import crypto from "node:crypto";
import type { AiPendingActionPayload } from "./config";

const MAX_AMOUNT = 1_000_000;
const MAX_DESCRIPTION_LENGTH = 200;
const MAX_NOTE_LENGTH = 240;
const MAX_METHOD_LENGTH = 60;
const ACTION_TTL_MS = 15 * 60 * 1000;

let fallbackSecret: string | null = null;

function getActionSigningSecret(): string {
  const configured = process.env.AI_ACTION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!fallbackSecret) {
    // Ephemeral process-scoped signing key when AI_ACTION_SECRET is unset
    fallbackSecret = crypto.randomBytes(32).toString("hex");
  }
  return fallbackSecret;
}

export function sanitizeUserText(input: unknown, maxLength = 2000): string {
  if (typeof input !== "string") return "";
  // Strip ASCII control characters except newlines and tabs
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

export function validateMoneyAmount(value: unknown): {
  ok: true;
  amount: number;
} | {
  ok: false;
  error: string;
} {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return { ok: false, error: "Amount must be a valid number greater than 0." };
  }
  if (num > MAX_AMOUNT) {
    return {
      ok: false,
      error: `Amount cannot exceed GH₵${MAX_AMOUNT.toLocaleString("en-GH")}.`,
    };
  }
  return { ok: true, amount: Math.round(num * 100) / 100 };
}

export function validateSaleProposal(args: {
  amount: unknown;
  description?: unknown;
  service_mode?: unknown;
}) {
  const amountCheck = validateMoneyAmount(args.amount);
  if (!amountCheck.ok) return amountCheck;

  const description = sanitizeUserText(args.description, MAX_DESCRIPTION_LENGTH) || null;
  const serviceMode = sanitizeUserText(args.service_mode, 40) || null;

  const payload: AiPendingActionPayload = {
    actionType: "record_sale",
    amount: amountCheck.amount,
    description,
    serviceMode,
  };
  return { ok: true as const, payload };
}

export function validateLedgerEntryProposal(args: {
  type: unknown;
  amount: unknown;
  description?: unknown;
  service_mode?: unknown;
}) {
  const entryType =
    args.type === "income" || args.type === "expense" || args.type === "capital"
      ? args.type
      : null;
  if (!entryType) {
    return {
      ok: false as const,
      error: "Ledger entry type must be income, expense, or capital.",
    };
  }

  const amountCheck = validateMoneyAmount(args.amount);
  if (!amountCheck.ok) return amountCheck;

  const description = sanitizeUserText(args.description, MAX_DESCRIPTION_LENGTH) || null;
  const serviceMode = sanitizeUserText(args.service_mode, 40) || null;

  const payload: AiPendingActionPayload = {
    actionType: "record_ledger_entry",
    entryType,
    amount: amountCheck.amount,
    description,
    serviceMode,
  };
  return { ok: true as const, payload };
}

export function validateDebtPaymentProposal(args: {
  debtId: unknown;
  customerName: unknown;
  currentBalance: unknown;
  amount: unknown;
  payment_method?: unknown;
  note?: unknown;
}) {
  const debtId = sanitizeUserText(args.debtId, 100);
  const customerName = sanitizeUserText(args.customerName, 120);
  const currentBalance = Number(args.currentBalance);
  if (!debtId || !customerName) {
    return { ok: false as const, error: "Could not identify the matching debt record." };
  }
  if (!Number.isFinite(currentBalance) || currentBalance <= 0) {
    return { ok: false as const, error: "This customer debt has no remaining balance." };
  }

  const amountCheck = validateMoneyAmount(args.amount);
  if (!amountCheck.ok) return amountCheck;

  if (amountCheck.amount > currentBalance) {
    return {
      ok: false as const,
      error: `Payment cannot exceed the remaining balance of GH₵${currentBalance.toFixed(2)}.`,
    };
  }

  const payload: AiPendingActionPayload = {
    actionType: "record_debt_payment",
    debtId,
    customerName,
    currentBalance: Math.round(currentBalance * 100) / 100,
    amount: amountCheck.amount,
    paymentMethod: sanitizeUserText(args.payment_method, MAX_METHOD_LENGTH) || null,
    note: sanitizeUserText(args.note, MAX_NOTE_LENGTH) || null,
  };
  return { ok: true as const, payload };
}

export function validateCustomerReplyProposal(args: {
  conversationId: unknown;
  customerId: unknown;
  customerName: unknown;
  replyText: unknown;
}) {
  const conversationId = sanitizeUserText(args.conversationId, 120);
  const customerId = sanitizeUserText(args.customerId, 120) || null;
  const customerName = sanitizeUserText(args.customerName, 120) || "Customer";
  const replyText = sanitizeUserText(args.replyText, 4000);

  if (!conversationId || conversationId === "announcement") {
    return {
      ok: false as const,
      error: "A valid customer conversation ID is required.",
    };
  }
  if (!replyText) {
    return {
      ok: false as const,
      error: "Reply message cannot be empty.",
    };
  }

  const payload: AiPendingActionPayload = {
    actionType: "send_customer_reply",
    conversationId,
    customerId,
    customerName,
    replyText,
  };
  return { ok: true as const, payload };
}

export function validateBusinessProfileUpdateProposal(args: {
  business_name?: unknown;
  category?: unknown;
  description?: unknown;
  country?: unknown;
  city?: unknown;
  town?: unknown;
  village?: unknown;
  suburb?: unknown;
  working_hours?: unknown;
}) {
  const updates: {
    business_name?: string;
    category?: string;
    description?: string | null;
    country?: string | null;
    city?: string | null;
    town?: string | null;
    village?: string | null;
    suburb?: string | null;
    working_hours?: Record<string, unknown> | null;
  } = {};

  if (args.business_name !== undefined) {
    const cleaned = sanitizeUserText(args.business_name, 100);
    if (cleaned.length < 2) {
      return {
        ok: false as const,
        error: "Business name must be at least 2 characters long.",
      };
    }
    updates.business_name = cleaned;
  }

  if (args.category !== undefined) {
    const cleaned = sanitizeUserText(args.category, 80);
    if (cleaned.length < 2) {
      return {
        ok: false as const,
        error: "Business category must be at least 2 characters long.",
      };
    }
    updates.category = cleaned;
  }

  if (args.description !== undefined) {
    updates.description =
      args.description === null ? null : sanitizeUserText(args.description, 600) || null;
  }

  for (const field of ["country", "city", "town", "village", "suburb"] as const) {
    const raw = args[field];
    if (raw !== undefined) {
      updates[field] = raw === null ? null : sanitizeUserText(raw, 80) || null;
    }
  }

  if (args.working_hours !== undefined) {
    if (args.working_hours === null) {
      updates.working_hours = null;
    } else if (
      typeof args.working_hours === "object" &&
      !Array.isArray(args.working_hours)
    ) {
      const sanitizedHours: Record<string, unknown> = {};
      const entries = Object.entries(args.working_hours as Record<string, unknown>).slice(
        0,
        14,
      );
      for (const [k, v] of entries) {
        const key = sanitizeUserText(k, 32);
        if (!key) continue;
        if (typeof v === "string") {
          sanitizedHours[key] = sanitizeUserText(v, 80);
        } else if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) {
          sanitizedHours[key] = v;
        } else if (typeof v === "object" && v !== null && !Array.isArray(v)) {
          const nested: Record<string, string | boolean> = {};
          for (const [nk, nv] of Object.entries(v as Record<string, unknown>).slice(0, 6)) {
            const nKey = sanitizeUserText(nk, 24);
            if (!nKey) continue;
            if (typeof nv === "string") nested[nKey] = sanitizeUserText(nv, 40);
            else if (typeof nv === "boolean") nested[nKey] = nv;
          }
          if (Object.keys(nested).length > 0) sanitizedHours[key] = nested;
        }
      }
      if (Object.keys(sanitizedHours).length === 0) {
        return {
          ok: false as const,
          error: "Working hours must contain at least one valid schedule entry.",
        };
      }
      updates.working_hours = sanitizedHours;
    } else {
      return {
        ok: false as const,
        error: "Working hours must be a structured schedule object.",
      };
    }
  }

  if (Object.keys(updates).length === 0) {
    return {
      ok: false as const,
      error: "Please specify at least one business profile field to update.",
    };
  }

  const payload: AiPendingActionPayload = {
    actionType: "update_business_profile",
    updates,
  };
  return { ok: true as const, payload };
}

type SignedEnvelope = {
  id: string;
  userId: string;
  projectId: string;
  exp: number;
  payload: AiPendingActionPayload;
};

export function signPendingActionToken({
  actionId,
  userId,
  projectId,
  payload,
  nowMs = Date.now(),
}: {
  actionId: string;
  userId: string;
  projectId: string;
  payload: AiPendingActionPayload;
  nowMs?: number;
}): { token: string; expiresAt: string } {
  const exp = nowMs + ACTION_TTL_MS;
  const envelope: SignedEnvelope = {
    id: actionId,
    userId,
    projectId,
    exp,
    payload,
  };
  const encoded = Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", getActionSigningSecret())
    .update(encoded)
    .digest("base64url");
  return {
    token: `${encoded}.${signature}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyPendingActionToken({
  token,
  expectedUserId,
  expectedProjectId,
  nowMs = Date.now(),
}: {
  token: string;
  expectedUserId: string;
  expectedProjectId: string;
  nowMs?: number;
}): {
  ok: true;
  id: string;
  payload: AiPendingActionPayload;
} | {
  ok: false;
  error: string;
} {
  if (typeof token !== "string" || !token.includes(".")) {
    return { ok: false, error: "This confirmation token is invalid. Please ask BuzAid AI again." };
  }
  const [encoded, providedSig] = token.split(".", 2);
  if (!encoded || !providedSig) {
    return { ok: false, error: "This confirmation token is invalid. Please ask BuzAid AI again." };
  }

  const expectedSig = crypto
    .createHmac("sha256", getActionSigningSecret())
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { ok: false, error: "This confirmation could not be verified. Please ask BuzAid AI again." };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as SignedEnvelope;
    if (
      !parsed ||
      typeof parsed.exp !== "number" ||
      parsed.userId !== expectedUserId ||
      parsed.projectId !== expectedProjectId ||
      !parsed.payload
    ) {
      return { ok: false, error: "This confirmation does not match your active business account." };
    }
    if (nowMs > parsed.exp) {
      return { ok: false, error: "This confirmation expired. Please repeat your request to try again." };
    }
    return { ok: true, id: parsed.id, payload: parsed.payload };
  } catch {
    return { ok: false, error: "This confirmation could not be read. Please ask BuzAid AI again." };
  }
}

export type ConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

const MAX_FULL_HISTORY_TURNS = 8;
const MAX_OLDER_HISTORY_SCAN = 20;
const MAX_USER_TURN_CHARS = 1000;
const MAX_ASSISTANT_TURN_CHARS = 1200;
const MAX_EARLIER_SUMMARY_CHARS = 280;

export function sanitizeConversationHistory(raw: unknown): ConversationTurn[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: ConversationTurn[] = [];
  for (const item of raw.slice(-12)) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === "user" || rec.role === "assistant" ? rec.role : null;
    if (!role) continue;
    const content = sanitizeUserText(rec.content, 1400);
    if (!content) continue;
    cleaned.push({ role, content });
  }
  return cleaned;
}

/**
 * Keeps the most recent turns verbatim (within tight character caps) and compresses
 * any earlier user questions into a single compact summary line so long chats stay
 * fast and accurate without bloating prompt tokens.
 */
export function compactConversationHistory(raw: unknown): {
  recentTurns: ConversationTurn[];
  earlierSummary: string | null;
} {
  if (!Array.isArray(raw)) {
    return { recentTurns: [], earlierSummary: null };
  }

  const valid: ConversationTurn[] = [];
  for (const item of raw.slice(-MAX_OLDER_HISTORY_SCAN)) {
    if (typeof item !== "object" || item === null) continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === "user" || rec.role === "assistant" ? rec.role : null;
    if (!role) continue;
    const maxLen = role === "user" ? MAX_USER_TURN_CHARS : MAX_ASSISTANT_TURN_CHARS;
    const content = sanitizeUserText(rec.content, maxLen);
    if (!content) continue;
    valid.push({ role, content });
  }

  if (valid.length <= MAX_FULL_HISTORY_TURNS) {
    return { recentTurns: valid, earlierSummary: null };
  }

  const splitIndex = valid.length - MAX_FULL_HISTORY_TURNS;
  const older = valid.slice(0, splitIndex);
  const recentTurns = valid.slice(splitIndex);

  const olderUserTopics: string[] = [];
  for (const turn of older) {
    if (turn.role !== "user") continue;
    const snippet = turn.content.replace(/\s+/g, " ").trim().slice(0, 72);
    if (snippet) olderUserTopics.push(snippet);
  }

  if (olderUserTopics.length === 0) {
    return { recentTurns, earlierSummary: null };
  }

  let summary = `Earlier owner questions: ${olderUserTopics.join(" | ")}`;
  if (summary.length > MAX_EARLIER_SUMMARY_CHARS) {
    summary = `${summary.slice(0, MAX_EARLIER_SUMMARY_CHARS - 1).trimEnd()}…`;
  }

  return { recentTurns, earlierSummary: summary };
}
