import "server-only";

import { GoogleGenAI } from "@google/genai";
import type {
  GerminiSharedSlotMetadata,
  GerminiSharedStatusStore,
} from "@/lib/ai/germini-status-store";

/**
 * Centralized 3-key GERMINI API management system for BuzAid.
 *
 * CRITICAL: Environment variable prefix is strictly "GERMINI" (G-E-R-M-I-N-I):
 *   KEY 1 — GERMINI_API_KEY   (ChatPage ONLY — no fallback key, no alternative provider)
 *   KEY 2 — GERMINI_API_KEY2  (Reserved / unused by ChatPage and AI Search)
 *   KEY 3 — GERMINI_API_KEY3  (Home Page AI Search ONLY)
 *
 * Strict allocation guarantee:
 * - ChatPage requests use ONLY KEY 1 (GERMINI_API_KEY).
 * - AI Search requests use ONLY KEY 3 (GERMINI_API_KEY3).
 *
 * Never exposes, returns, or logs actual API key values.
 * Features:
 * - Background server-startup initialization without live test API calls
 * - Pre-warmed preferred + backup clients for instant first-message readiness
 * - O(1) allocation-free hot-path key selection with bitmask scoping & failover
 * - Optional, non-blocking shared status metadata sync for multi-instance deployments
 * - Shared-project quota detection, Retry-After cooldowns, safe concurrency, and metrics
 */

export const GERMINI_KEY_SLOTS = [
  { id: "KEY 1", envName: "GERMINI_API_KEY" },
  { id: "KEY 2", envName: "GERMINI_API_KEY2" },
  { id: "KEY 3", envName: "GERMINI_API_KEY3" },
] as const;

export type GerminiKeyId = (typeof GERMINI_KEY_SLOTS)[number]["id"];
export type GerminiKeyEnvName = (typeof GERMINI_KEY_SLOTS)[number]["envName"];

export const CHAT_GERMINI_KEY_IDS: readonly GerminiKeyId[] = ["KEY 1"];
export const SEARCH_GERMINI_KEY_IDS: readonly GerminiKeyId[] = ["KEY 3"];

export type GerminiErrorCategory =
  | "rate_limit"
  | "quota"
  | "auth_key"
  | "provider_transient"
  | "network"
  | "timeout"
  | "stream_error"
  | "invalid_request"
  | "not_configured"
  | "app_error"
  | "unknown";

export type GerminiKeyStatus = "healthy" | "cooldown" | "recovering" | "missing";

export type GerminiFeature =
  | "business_chat"
  | "message_alert"
  | "ai_search"
  | "other";

export type GerminiResetSource = "retry_after" | "cooldown" | "daily_pacific";

export type ClassifiedGerminiError = {
  category: GerminiErrorCategory;
  shouldRotateKey: boolean;
  cooldownMs: number;
  httpStatus: number;
  userMessage: string;
  resetAt?: string;
  resetSource?: GerminiResetSource;
  retryAfterSeconds?: number;
};

export type GerminiFailoverMeta = {
  keyId: GerminiKeyId;
  attempt: number;
  switched: boolean;
  latencyMs: number;
};

export type GerminiAttemptEvent = {
  keyId: GerminiKeyId;
  attempt: number;
  outcome: "start" | "success" | "failure" | "failover" | "timeout" | "aborted";
  category?: GerminiErrorCategory;
  latencyMs?: number;
  cooldownMs?: number;
  httpStatus?: number | null;
  errorName?: string;
  errorCode?: string | null;
  diagnosticMessage?: string;
  sharedQuotaSuspected?: boolean;
};

export type SafeProviderErrorDetails = {
  errorName: string;
  httpStatus: number | null;
  errorCode: string | null;
  causeName: string | null;
  causeCode: string | null;
  redactedMessage: string;
  combinedUpper: string;
};

export type GerminiKeyHealthSnapshot = {
  id: GerminiKeyId;
  configured: boolean;
  status: GerminiKeyStatus;
  preferred: boolean;
  nextBackup: boolean;
  cooldownRemainingSeconds: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastFailureCategory: GerminiErrorCategory | null;
  successCount: number;
  failureCount: number;
  rateLimitCount: number;
  quotaCount: number;
  inFlight: number;
  avgLatencyMs: number;
};

export type GerminiFeatureMetricsSnapshot = {
  requests: number;
  avgLatencyMs: number;
};

export type GerminiSharedStorageStatus = "disabled" | "ready" | "unavailable";

export type GerminiHealthSnapshot = {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  keySwitches: number;
  quotaAndRateLimitFailures: number;
  avgResponseTimeMs: number;
  avgTtftMs: number;
  avgToolMs: number;
  avgFailoverMs: number;
  avgKeySelectionUs: number;
  lastKeySelectionUs: number;
  keySelectionSamples: number;
  streamingRequests: number;
  featureMetrics: Record<GerminiFeature, GerminiFeatureMetricsSnapshot>;
  preferredKeyId: GerminiKeyId | null;
  nextBackupKeyId: GerminiKeyId | null;
  configuredKeyCount: number;
  eligibleKeyCount: number;
  cooldownKeyCount: number;
  prewarmedClientCount: number;
  initialized: boolean;
  initializedAt: string | null;
  backgroundMaintenanceActive: boolean;
  lastBackgroundRefreshAt: string | null;
  lastEnvSyncAt: string | null;
  lastSharedSyncAt: string | null;
  lastSharedQuotaSuspectedAt: string | null;
  sharedStorageStatus: GerminiSharedStorageStatus;
  keys: GerminiKeyHealthSnapshot[];
};

type InternalSlotState = {
  id: GerminiKeyId;
  envName: GerminiKeyEnvName;
  apiKey: string | null;
  client: GoogleGenAI | null;
  cooldownUntil: number;
  consecutiveFailures: number;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  lastFailureCategory: GerminiErrorCategory | null;
  lastUpdatedAt: number;
  successCount: number;
  failureCount: number;
  rateLimitCount: number;
  quotaCount: number;
  inFlight: number;
  latencyTotalMs: number;
  latencySamples: number;
};

type ManagerDeps = {
  readEnv?: (name: GerminiKeyEnvName) => string | undefined;
  createClient?: (apiKey: string) => GoogleGenAI;
  now?: () => number;
  highResNowMs?: () => number;
  sharedStore?: GerminiSharedStatusStore | null;
  maintenanceIntervalMs?: number;
};

type FeatureMetricBucket = {
  requests: number;
  latencyTotalMs: number;
  latencySamples: number;
};

type ManagerMetrics = {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  keySwitches: number;
  quotaAndRateLimitFailures: number;
  latencyTotalMs: number;
  latencySamples: number;
  ttftTotalMs: number;
  ttftSamples: number;
  toolTotalMs: number;
  toolSamples: number;
  failoverTotalMs: number;
  failoverSamples: number;
  keySelectionTotalUs: number;
  lastKeySelectionUs: number;
  keySelectionSamples: number;
  streamingRequests: number;
  features: Record<GerminiFeature, FeatureMetricBucket>;
};

export class GerminiPoolError extends Error {
  category: GerminiErrorCategory;
  httpStatus: number;
  userMessage: string;
  attempts: number;
  sharedQuotaSuspected: boolean;
  resetAt?: string;
  resetSource?: GerminiResetSource;
  retryAfterSeconds?: number;
  diagnosticDetails?: SafeProviderErrorDetails | null;

  constructor(
    classified: ClassifiedGerminiError,
    attempts: number,
    sharedQuotaSuspected = false,
    diagnosticDetails?: SafeProviderErrorDetails | null,
  ) {
    super(classified.userMessage);
    this.name = "GerminiPoolError";
    this.category = classified.category;
    this.httpStatus = classified.httpStatus;
    this.userMessage = classified.userMessage;
    this.attempts = attempts;
    this.sharedQuotaSuspected = sharedQuotaSuspected;
    this.resetAt = classified.resetAt;
    this.resetSource = classified.resetSource;
    this.retryAfterSeconds = classified.retryAfterSeconds;
    this.diagnosticDetails = diagnosticDetails ?? null;
  }
}

/**
 * Computes the UTC epoch ms for the next midnight in America/Los_Angeles (handles PST/PDT).
 * Used only when Gemini indicates a daily quota limit without sending a Retry-After header.
 */
function getNextPacificMidnightMs(nowMs: number): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(new Date(nowMs));
  const getPart = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);

  const hour = getPart("hour");
  const minute = getPart("minute");
  const second = getPart("second");
  const elapsedTodayMs = ((hour * 60 + minute) * 60 + second) * 1000;
  // Approximate next midnight PT, then nudge to exact 00:00:00 PT across DST transitions.
  let candidate = nowMs + (24 * 60 * 60_000 - elapsedTodayMs);
  for (let i = 0; i < 3; i += 1) {
    const cParts = formatter.formatToParts(new Date(candidate));
    const cHour = Number(cParts.find((p) => p.type === "hour")?.value ?? 0);
    const cMin = Number(cParts.find((p) => p.type === "minute")?.value ?? 0);
    const cSec = Number(cParts.find((p) => p.type === "second")?.value ?? 0);
    if (cHour === 0 && cMin === 0 && cSec === 0) break;
    const deltaSeconds = cHour >= 12 ? (24 - cHour) * 3600 - cMin * 60 - cSec : -(cHour * 3600 + cMin * 60 + cSec);
    candidate += deltaSeconds * 1000;
  }
  return candidate > nowMs ? candidate : nowMs + 60 * 60_000;
}

function defaultCreateClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

function parseRetryAfterMs(error: unknown, nowMs: number): number | null {
  if (typeof error !== "object" || error === null) return null;
  const record = error as Record<string, unknown>;
  const headers =
    (record.headers as Record<string, unknown> | undefined) ??
    ((record.response as Record<string, unknown> | undefined)?.headers as
      | Record<string, unknown>
      | undefined);
  if (!headers) return null;

  let raw: unknown = headers["retry-after"] ?? headers["Retry-After"];
  if (
    !raw &&
    typeof (headers as { get?: (k: string) => unknown }).get === "function"
  ) {
    raw = (headers as { get: (k: string) => unknown }).get("retry-after");
  }
  if (typeof raw !== "string" && typeof raw !== "number") return null;

  const asSeconds = Number(raw);
  if (Number.isFinite(asSeconds) && asSeconds > 0) {
    return Math.min(10 * 60_000, Math.max(10_000, Math.round(asSeconds * 1000)));
  }
  if (typeof raw === "string") {
    const parsedDate = Date.parse(raw);
    if (Number.isFinite(parsedDate)) {
      const diff = parsedDate - nowMs;
      if (diff > 0) {
        return Math.min(10 * 60_000, Math.max(10_000, diff));
      }
    }
  }
  return null;
}

function redactSensitiveText(
  raw: string,
  extraSecrets: readonly string[] = [],
): string {
  let out = raw;
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join("[REDACTED_KEY]");
    }
  }
  out = out
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, "[REDACTED_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._\-~+/=]+/gi, "Bearer [REDACTED]")
    .replace(/x-goog-api-key["']?\s*[:=]\s*["']?[^\s"',}]+/gi, "x-goog-api-key=[REDACTED]")
    .replace(/\s+/g, " ")
    .trim();
  return out.length > 260 ? `${out.slice(0, 257)}...` : out;
}

function tryParseErrorBodyJson(body: unknown): {
  status: number | null;
  code: string | null;
  message: string | null;
} {
  if (typeof body !== "string" || !body.trim().startsWith("{")) {
    return { status: null, code: null, message: null };
  }
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const inner =
      parsed.error && typeof parsed.error === "object"
        ? (parsed.error as Record<string, unknown>)
        : parsed;
    const numStatus =
      typeof inner.code === "number" && Number.isFinite(inner.code)
        ? inner.code
        : typeof inner.status === "number" && Number.isFinite(inner.status)
          ? inner.status
          : null;
    const strCode =
      typeof inner.status === "string" && inner.status.trim()
        ? inner.status.trim()
        : typeof inner.code === "string" && inner.code.trim()
          ? inner.code.trim()
          : null;
    const strMessage =
      typeof inner.message === "string" && inner.message.trim()
        ? inner.message.trim()
        : null;
    return { status: numStatus, code: strCode, message: strMessage };
  } catch {
    return { status: null, code: null, message: null };
  }
}

export function extractSafeProviderErrorDetails(
  error: unknown,
  extraSecrets: readonly string[] = [],
): SafeProviderErrorDetails {
  const names: string[] = [];
  const codes: string[] = [];
  const messages: string[] = [];
  let httpStatus: number | null = null;
  let primaryName = "UnknownError";
  let primaryCode: string | null = null;
  let causeName: string | null = null;
  let causeCode: string | null = null;

  let current: unknown = error;
  for (let depth = 0; depth < 4 && current !== null && current !== undefined; depth += 1) {
    if (typeof current === "string") {
      if (current.trim()) messages.push(current.trim());
      break;
    }
    if (typeof current !== "object") break;

    const record = current as Record<string, unknown>;
    const name =
      typeof record.name === "string" && record.name.trim()
        ? record.name.trim()
        : current instanceof Error
          ? current.constructor?.name || "Error"
          : "";
    if (name) {
      names.push(name);
      if (depth === 0) primaryName = name;
      else if (!causeName) causeName = name;
    }

    const statusCandidate =
      record.status ??
      record.statusCode ??
      (record.response as Record<string, unknown> | undefined)?.status;
    if (
      httpStatus === null &&
      typeof statusCandidate === "number" &&
      Number.isFinite(statusCandidate) &&
      statusCandidate >= 100 &&
      statusCandidate <= 599
    ) {
      httpStatus = statusCandidate;
    }

    if (typeof record.code === "number" && Number.isFinite(record.code)) {
      if (httpStatus === null && record.code >= 100 && record.code <= 599) {
        httpStatus = record.code;
      }
      const codeStr = String(record.code);
      codes.push(codeStr);
      if (depth === 0 && !primaryCode) primaryCode = codeStr;
      else if (depth > 0 && !causeCode) causeCode = codeStr;
    } else if (typeof record.code === "string" && record.code.trim()) {
      const codeStr = record.code.trim();
      codes.push(codeStr);
      if (depth === 0 && !primaryCode) primaryCode = codeStr;
      else if (depth > 0 && !causeCode) causeCode = codeStr;
    }

    if (typeof record.providerStatus === "string" && record.providerStatus.trim()) {
      const ps = record.providerStatus.trim();
      codes.push(ps);
      if (depth === 0 && !primaryCode) primaryCode = ps;
    }

    if (typeof record.message === "string" && record.message.trim()) {
      messages.push(record.message.trim());
    }

    const bodyInfo = tryParseErrorBodyJson(record.body);
    if (httpStatus === null && bodyInfo.status !== null) {
      httpStatus = bodyInfo.status;
    }
    if (bodyInfo.code) {
      codes.push(bodyInfo.code);
      if (depth === 0 && !primaryCode) primaryCode = bodyInfo.code;
    }
    if (bodyInfo.message) {
      messages.push(bodyInfo.message);
    }

    // Some SDK/SSE error payloads wrap `{ error: { code, status, message } }` directly
    if (record.error && typeof record.error === "object" && !Array.isArray(record.error)) {
      const nestedErr = record.error as Record<string, unknown>;
      const nestedStatus =
        typeof nestedErr.code === "number" && Number.isFinite(nestedErr.code)
          ? nestedErr.code
          : typeof nestedErr.status === "number" && Number.isFinite(nestedErr.status)
            ? nestedErr.status
            : null;
      if (httpStatus === null && nestedStatus !== null && nestedStatus >= 100 && nestedStatus <= 599) {
        httpStatus = nestedStatus;
      }
      const nestedCode =
        typeof nestedErr.status === "string" && nestedErr.status.trim()
          ? nestedErr.status.trim()
          : typeof nestedErr.code === "string" && nestedErr.code.trim()
            ? nestedErr.code.trim()
            : null;
      if (nestedCode) {
        codes.push(nestedCode);
        if (depth === 0 && !primaryCode) primaryCode = nestedCode;
      }
      if (typeof nestedErr.message === "string" && nestedErr.message.trim()) {
        messages.push(nestedErr.message.trim());
      }
    }

    current = record.cause;
  }

  const redactedMessage = redactSensitiveText(
    messages.find((m) => m.length > 0) ?? "",
    extraSecrets,
  );
  const combinedUpper = [
    ...names,
    ...codes,
    ...messages.map((m) => redactSensitiveText(m, extraSecrets)),
  ]
    .join(" ")
    .toUpperCase();

  return {
    errorName: primaryName,
    httpStatus,
    errorCode: primaryCode,
    causeName,
    causeCode,
    redactedMessage,
    combinedUpper,
  };
}

export function classifyGerminiError(
  error: unknown,
  nowMs = Date.now(),
  extraSecrets: readonly string[] = [],
): ClassifiedGerminiError {
  if (error instanceof GerminiPoolError) {
    return {
      category: error.category,
      shouldRotateKey: false,
      cooldownMs: 0,
      httpStatus: error.httpStatus,
      userMessage: error.userMessage,
    };
  }

  const retryAfterMs = parseRetryAfterMs(error, nowMs);
  const details = extractSafeProviderErrorDetails(error, extraSecrets);
  const status = details.httpStatus;
  const upper = details.combinedUpper;
  const errorName = details.errorName;

  // Missing server env configuration -> never rotate
  if (
    upper.includes("NOT CONFIGURED") ||
    upper.includes("NO GERMINI") ||
    upper.includes("GERMINI_API_KEY")
  ) {
    return {
      category: "not_configured",
      shouldRotateKey: false,
      cooldownMs: 0,
      httpStatus: 503,
      userMessage:
        "BuzAid AI is not configured yet. Add GERMINI_API_KEY in your server environment variables.",
    };
  }

  // Confirmed quota exhaustion -> long cooldown, switch immediately to backup key
  if (
    upper.includes("QUOTA") ||
    upper.includes("BILLING") ||
    upper.includes("CREDITS") ||
    upper.includes("DAILY LIMIT")
  ) {
    const isDailyQuota =
      upper.includes("DAILY") ||
      upper.includes("PERDAY") ||
      upper.includes("PER_DAY") ||
      upper.includes("PER DAY") ||
      upper.includes("RPD");
    const cooldownMs = retryAfterMs ?? 5 * 60_000;
    const resetSource: GerminiResetSource =
      retryAfterMs !== null
        ? "retry_after"
        : isDailyQuota
          ? "daily_pacific"
          : "cooldown";
    const resetAtMs =
      resetSource === "daily_pacific"
        ? getNextPacificMidnightMs(nowMs)
        : nowMs + cooldownMs;
    return {
      category: "quota",
      shouldRotateKey: true,
      cooldownMs,
      httpStatus: 429,
      userMessage:
        "The AI assistant has temporarily reached its usage limit. Please try again later.",
      resetAt: new Date(resetAtMs).toISOString(),
      resetSource,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
    };
  }

  // Rate limiting -> rotate immediately and respect Retry-After
  if (
    status === 429 ||
    errorName === "RateLimitError" ||
    upper.includes("RESOURCE_EXHAUSTED") ||
    upper.includes("RATE_LIMIT") ||
    upper.includes("RATE LIMIT") ||
    upper.includes("TOO_MANY_REQUESTS") ||
    upper.includes("TOO MANY REQUESTS") ||
    (upper.includes("EXCEEDED") && upper.includes("LIMIT"))
  ) {
    const cooldownMs = retryAfterMs ?? 60_000;
    const resetSource: GerminiResetSource =
      retryAfterMs !== null ? "retry_after" : "cooldown";
    const resetAtMs = nowMs + cooldownMs;
    return {
      category: "rate_limit",
      shouldRotateKey: true,
      cooldownMs,
      httpStatus: 429,
      userMessage:
        "The AI assistant has temporarily reached its usage limit. Please try again later.",
      resetAt: new Date(resetAtMs).toISOString(),
      resetSource,
      retryAfterSeconds: Math.max(1, Math.ceil(cooldownMs / 1000)),
    };
  }

  // Key-specific authentication / permission failure -> rotate in case backup key is valid
  if (
    status === 401 ||
    status === 403 ||
    errorName === "AuthenticationError" ||
    errorName === "PermissionDeniedError" ||
    upper.includes("UNAUTHENTICATED") ||
    upper.includes("API_KEY_INVALID") ||
    upper.includes("API KEY NOT VALID") ||
    upper.includes("API KEY EXPIRED") ||
    upper.includes("API_KEY_EXPIRED") ||
    upper.includes("INVALID AUTHENTICATION") ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("PERMISSION DENIED") ||
    upper.includes("ACCESS_DENIED")
  ) {
    return {
      category: "auth_key",
      shouldRotateKey: true,
      cooldownMs: 10 * 60_000,
      httpStatus: 503,
      userMessage:
        "BuzAid AI could not authenticate with the server API keys. Check your GERMINI_API_KEY configuration.",
    };
  }

  // Never rotate keys for client/request/schema/model bugs affecting all keys equally.
  if (
    status === 400 ||
    status === 404 ||
    status === 422 ||
    errorName === "BadRequestError" ||
    errorName === "NotFoundError" ||
    errorName === "UnprocessableEntityError" ||
    errorName === "InvalidRequestError" ||
    upper.includes("INVALID_ARGUMENT") ||
    upper.includes("INVALID ARGUMENT") ||
    upper.includes("INVALID_REQUEST") ||
    upper.includes("BAD_REQUEST") ||
    upper.includes("FAILED_PRECONDITION") ||
    upper.includes("MALFORMED_FUNCTION") ||
    upper.includes("FUNCTION_DECLARATION") ||
    upper.includes("UNSUPPORTED MODEL") ||
    upper.includes("MODEL NOT FOUND") ||
    upper.includes("NOT_FOUND") ||
    upper.includes("RESPONSE_SCHEMA") ||
    upper.includes("INVALID JSON RESPONSE") ||
    upper.includes("INVALID RESPONSE STRUCTURE")
  ) {
    const isModelError =
      status === 404 ||
      errorName === "NotFoundError" ||
      upper.includes("MODEL NOT FOUND") ||
      upper.includes("UNSUPPORTED MODEL");
    return {
      category: "invalid_request",
      shouldRotateKey: false,
      cooldownMs: 0,
      httpStatus: status === 404 ? 404 : 400,
      userMessage: isModelError
        ? "The selected AI model is currently unavailable or not supported by the provider. Try switching models in AI Settings."
        : "BuzAid AI rejected this request format. Please try again or switch models in AI Settings.",
    };
  }

  // Request timeout -> short cooldown, try backup key immediately
  if (
    status === 408 ||
    status === 504 ||
    errorName === "APIConnectionTimeoutError" ||
    errorName === "ContinuationTimeoutError" ||
    errorName === "RequestTimeoutError" ||
    upper.includes("TIMEOUT") ||
    upper.includes("TIMED OUT") ||
    (upper.includes("ABORT") && !upper.includes("ECONNABORTED")) ||
    upper.includes("ETIMEDOUT") ||
    upper.includes("DEADLINE_EXCEEDED")
  ) {
    return {
      category: "timeout",
      shouldRotateKey: true,
      cooldownMs: 15_000,
      httpStatus: 504,
      userMessage:
        "BuzAid AI took too long to respond right now. Please try again in a moment.",
    };
  }

  // Stream interruption / incomplete / continuation error
  if (
    errorName === "ContinuationInterruptedError" ||
    errorName === "GerminiStreamError" ||
    upper.includes("CONTINUATION_INTERRUPTED") ||
    upper.includes("STREAM ENDED") ||
    upper.includes("STREAM_ERROR") ||
    upper.includes("INCOMPLETE STREAM")
  ) {
    return {
      category: "stream_error",
      shouldRotateKey: true,
      cooldownMs: 10_000,
      httpStatus: 502,
      userMessage:
        "The AI response stream was interrupted before finishing. Please tap Retry to try again.",
    };
  }

  // Network / transport errors (including @google/genai APIConnectionError wrapping fetch failed)
  if (
    errorName === "APIConnectionError" ||
    errorName === "ConnectionError" ||
    upper.includes("ECONNRESET") ||
    upper.includes("ECONNREFUSED") ||
    upper.includes("ECONNABORTED") ||
    upper.includes("EPIPE") ||
    upper.includes("BROKEN PIPE") ||
    upper.includes("PREMATURE CLOSE") ||
    upper.includes("UNEXPECTED END") ||
    upper.includes("ENOTFOUND") ||
    upper.includes("EAI_AGAIN") ||
    upper.includes("UND_ERR_") ||
    upper.includes("FETCH FAILED") ||
    upper.includes("UNABLE TO MAKE REQUEST") ||
    upper.includes("SOCKET HANG UP") ||
    upper.includes("NETWORK ERROR") ||
    upper.includes("TERMINATED")
  ) {
    return {
      category: "network",
      shouldRotateKey: true,
      cooldownMs: 15_000,
      httpStatus: 503,
      userMessage:
        "Could not reach the AI provider due to a network interruption. Please tap Retry in a moment.",
    };
  }

  // Temporary provider / server errors -> short cooldown and bounded failover
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 529 ||
    errorName === "InternalServerError" ||
    upper.includes("UNAVAILABLE") ||
    upper.includes("OVERLOADED") ||
    upper.includes("CAPACITY") ||
    upper.includes("INTERNAL")
  ) {
    return {
      category: "provider_transient",
      shouldRotateKey: true,
      cooldownMs: retryAfterMs ?? 20_000,
      httpStatus: 503,
      userMessage:
        "BuzAid AI's provider is temporarily busy right now. Please try again shortly.",
    };
  }

  // Local JS / application bugs — do NOT waste backup keys rotating
  if (
    errorName === "TypeError" ||
    errorName === "ReferenceError" ||
    errorName === "SyntaxError" ||
    errorName === "RangeError" ||
    errorName === "URIError"
  ) {
    return {
      category: "app_error",
      shouldRotateKey: false,
      cooldownMs: 0,
      httpStatus: 500,
      userMessage:
        "An unexpected server error occurred while handling your AI request. Please try again.",
    };
  }

  return {
    category: "unknown",
    shouldRotateKey: false,
    cooldownMs: 0,
    httpStatus: 502,
    userMessage:
      "BuzAid AI could not complete this request right now. Please try again.",
  };
}

function createAbortError(message: string): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

async function runWithAttemptControl<T>(options: {
  timeoutMs?: number;
  externalSignal?: AbortSignal;
  operation: (signal: AbortSignal) => Promise<T>;
}): Promise<T> {
  const { timeoutMs, externalSignal, operation } = options;
  if (externalSignal?.aborted) {
    throw createAbortError("GERMINI_REQUEST_ABORTED");
  }

  const attemptController = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const onExternalAbort = () => {
    attemptController.abort(externalSignal?.reason ?? createAbortError("GERMINI_REQUEST_ABORTED"));
  };

  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  const abortPromise = new Promise<never>((_, reject) => {
    const handleAbort = () => {
      if (timedOut) {
        reject(new Error(`GERMINI_TIMEOUT after ${timeoutMs}ms`));
      } else {
        reject(createAbortError("GERMINI_REQUEST_ABORTED"));
      }
    };
    if (attemptController.signal.aborted) {
      handleAbort();
      return;
    }
    attemptController.signal.addEventListener("abort", handleAbort, { once: true });
  });

  if (timeoutMs && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      attemptController.abort(new Error(`GERMINI_TIMEOUT after ${timeoutMs}ms`));
    }, timeoutMs);
  }

  try {
    const opPromise = Promise.resolve().then(() => operation(attemptController.signal));
    // Prevent unhandled rejection if the losing promise rejects after timeout/abort wins the race
    opPromise.catch(() => {});
    return await Promise.race([opPromise, abortPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

function defaultHighResNowMs(): number {
  return typeof globalThis.performance?.now === "function"
    ? globalThis.performance.now()
    : Date.now();
}

export class GerminiKeyManager {
  private readonly readEnv: (name: GerminiKeyEnvName) => string | undefined;
  private readonly createClientFn: (apiKey: string) => GoogleGenAI;
  private readonly nowFn: () => number;
  private readonly highResNowMsFn: () => number;
  private readonly slots: InternalSlotState[];
  private readonly slotIndexById = new Map<GerminiKeyId, number>();

  private static readonly ENV_SYNC_TTL_MS = 60_000;
  private static readonly DEFAULT_MAINTENANCE_INTERVAL_MS = 60_000;
  private static readonly SHARED_METADATA_TTL_MS = 10 * 60_000;
  private static readonly SHARED_PULL_TTL_MS = 2 * 60_000;
  private static readonly SHARED_PERSIST_DEBOUNCE_MS = 2_000;
  private static readonly SHARED_HEALTHY_PERSIST_INTERVAL_MS = 30_000;
  private static readonly SHARED_RECOVERY_PULL_COOLDOWN_MS = 15_000;

  private readonly maintenanceIntervalMs: number;
  private sharedStore: GerminiSharedStatusStore | null;
  private sharedStorageStatus: GerminiSharedStorageStatus = "disabled";

  // Pre-computed O(1) hot-path readiness cache (rebuilt ONLY on state changes / cooldown expiry)
  private readonly allSlotsMask = (1 << GERMINI_KEY_SLOTS.length) - 1;
  private preferredSlotIndex = -1;
  private nextBackupSlotIndex = -1;
  private readyFallbackOrder: number[] = [];
  private nextCooldownExpiryAt = 0;

  private envBootstrapped = false;
  private lastEnvSyncAt = 0;
  private configuredKeyCountCached = 0;

  // Background initialization & maintenance lifecycle
  private initialized = false;
  private initializedAt: number | null = null;
  private initPromise: Promise<void> | null = null;
  private maintenanceTimer: ReturnType<typeof setInterval> | null = null;
  private lastBackgroundRefreshAt: number | null = null;

  // Shared storage sync throttling
  private sharedPullInFlight: Promise<boolean> | null = null;
  private sharedPersistTimer: ReturnType<typeof setTimeout> | null = null;
  private sharedPersistInFlight = false;
  private sharedPersistPending = false;
  private lastSharedSyncAt: number | null = null;
  private lastSharedQuotaSuspectedAt: number | null = null;
  private lastSharedPullAttemptAt = 0;
  private lastSharedHealthyPersistAt = 0;

  private readonly metrics: ManagerMetrics = {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    keySwitches: 0,
    quotaAndRateLimitFailures: 0,
    latencyTotalMs: 0,
    latencySamples: 0,
    ttftTotalMs: 0,
    ttftSamples: 0,
    toolTotalMs: 0,
    toolSamples: 0,
    failoverTotalMs: 0,
    failoverSamples: 0,
    keySelectionTotalUs: 0,
    lastKeySelectionUs: 0,
    keySelectionSamples: 0,
    streamingRequests: 0,
    features: {
      business_chat: { requests: 0, latencyTotalMs: 0, latencySamples: 0 },
      message_alert: { requests: 0, latencyTotalMs: 0, latencySamples: 0 },
      ai_search: { requests: 0, latencyTotalMs: 0, latencySamples: 0 },
      other: { requests: 0, latencyTotalMs: 0, latencySamples: 0 },
    },
  };

  constructor(deps: ManagerDeps = {}) {
    this.readEnv = deps.readEnv ?? ((name) => process.env[name]);
    this.createClientFn = deps.createClient ?? defaultCreateClient;
    this.nowFn = deps.now ?? (() => Date.now());
    this.highResNowMsFn = deps.highResNowMs ?? defaultHighResNowMs;
    this.sharedStore = deps.sharedStore ?? null;
    this.sharedStorageStatus = this.sharedStore?.enabled ? "ready" : "disabled";
    this.maintenanceIntervalMs = Math.max(
      1_000,
      deps.maintenanceIntervalMs ?? GerminiKeyManager.DEFAULT_MAINTENANCE_INTERVAL_MS,
    );

    this.slots = GERMINI_KEY_SLOTS.map((slot, index) => {
      this.slotIndexById.set(slot.id, index);
      return {
        id: slot.id,
        envName: slot.envName,
        apiKey: null,
        client: null,
        cooldownUntil: 0,
        consecutiveFailures: 0,
        lastSuccessAt: null,
        lastFailureAt: null,
        lastFailureCategory: null,
        lastUpdatedAt: 0,
        successCount: 0,
        failureCount: 0,
        rateLimitCount: 0,
        quotaCount: 0,
        inFlight: 0,
        latencyTotalMs: 0,
        latencySamples: 0,
      };
    });

    this.syncKeysFromEnv(true);
    this.recomputeReadinessPointers(this.nowFn());
  }

  /**
   * Attaches an optional shared status store (used for multi-instance coordination)
   * without recreating the singleton or resetting healthy state.
   */
  public attachSharedStatusStore(store: GerminiSharedStatusStore | null): void {
    this.sharedStore = store;
    this.sharedStorageStatus = store?.enabled ? "ready" : "disabled";
  }

  /**
   * Idempotent background initialization invoked at server startup (instrumentation.ts).
   * - Loads the 3 env vars (KEY 1–KEY 2 ChatPage, KEY 3 AI Search)
   * - Pre-warms preferred & next-backup SDK client instances in memory (ZERO network calls)
   * - Starts periodic background maintenance to expire cooldowns and refresh status
   * - Hydrates safe shared status metadata asynchronously without blocking callers
   */
  public initializeInBackground(options?: {
    startMaintenance?: boolean;
  }): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }

    const startMaintenance = options?.startMaintenance ?? true;
    const nowMs = this.nowFn();

    if (!this.envBootstrapped || this.configuredKeyCountCached === 0) {
      this.syncKeysFromEnv(true);
    }
    this.recomputeReadinessPointers(nowMs);
    this.prewarmPreferredClients(false);

    if (!this.initialized) {
      this.initialized = true;
      this.initializedAt = nowMs;
    }

    if (startMaintenance) {
      this.startBackgroundMaintenance();
    }

    this.initPromise = this.hydrateSharedStatusIfAvailable(true)
      .then(() => {
        this.lastBackgroundRefreshAt = this.nowFn();
        this.prewarmPreferredClients(true);
      })
      .catch(() => {
        // Shared storage hydration is strictly best-effort and must never throw.
      })
      .finally(() => {
        // Allow future explicit re-init only if never finished? No: keep initialized flag
        // and let periodic maintenance handle ongoing refreshes so init runs once.
      });

    return this.initPromise;
  }

  /**
   * Pre-warms in-memory GoogleGenAI client wrappers (no live API calls!) so the
   * very first AI chat/search/alert request pays zero SDK construction overhead.
   */
  private prewarmPreferredClients(includeBackup: boolean): void {
    if (this.preferredSlotIndex >= 0) {
      const preferred = this.slots[this.preferredSlotIndex];
      if (preferred.apiKey && !preferred.client) {
        try {
          preferred.client = this.createClientFn(preferred.apiKey);
        } catch {
          // Defer error handling to actual request execution.
        }
      }
    }

    if (includeBackup && this.nextBackupSlotIndex >= 0) {
      const backupIndex = this.nextBackupSlotIndex;
      queueMicrotask(() => {
        const backup = this.slots[backupIndex];
        if (backup?.apiKey && !backup.client) {
          try {
            backup.client = this.createClientFn(backup.apiKey);
          } catch {
            // Defer error handling to actual request execution.
          }
        }
      });
    }

    // Also pre-warm KEY 3 (AI Search) asynchronously with zero network calls
    if (includeBackup) {
      const searchSlotIndex = this.slotIndexById.get("KEY 3");
      if (searchSlotIndex !== undefined) {
        queueMicrotask(() => {
          const searchSlot = this.slots[searchSlotIndex];
          if (searchSlot?.apiKey && !searchSlot.client) {
            try {
              searchSlot.client = this.createClientFn(searchSlot.apiKey);
            } catch {
              // Defer error handling to actual request execution.
            }
          }
        });
      }
    }
  }

  /**
   * Starts a single unref'd background timer that clears expired cooldowns,
   * refreshes env vars calmly, and syncs expired shared metadata if enabled.
   */
  public startBackgroundMaintenance(): void {
    if (this.maintenanceTimer) return;
    const timer = setInterval(() => {
      this.refreshExpiredStatus();
    }, this.maintenanceIntervalMs);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
    this.maintenanceTimer = timer;
  }

  /**
   * Stops background timers cleanly (for graceful shutdown or unit tests).
   */
  public dispose(): void {
    if (this.maintenanceTimer) {
      clearInterval(this.maintenanceTimer);
      this.maintenanceTimer = null;
    }
    if (this.sharedPersistTimer) {
      clearTimeout(this.sharedPersistTimer);
      this.sharedPersistTimer = null;
    }
  }

  /**
   * Lightweight periodic maintenance pass (runs off the request hot path).
   */
  public refreshExpiredStatus(): void {
    const nowMs = this.nowFn();
    this.lastBackgroundRefreshAt = nowMs;

    const envChanged =
      !this.envBootstrapped ||
      this.configuredKeyCountCached === 0 ||
      nowMs - this.lastEnvSyncAt >= GerminiKeyManager.ENV_SYNC_TTL_MS
        ? this.syncKeysFromEnv(true)
        : false;

    const cooldownExpired =
      this.nextCooldownExpiryAt > 0 && nowMs >= this.nextCooldownExpiryAt;

    if (envChanged || cooldownExpired) {
      this.recomputeReadinessPointers(nowMs);
      this.prewarmPreferredClients(false);
    }

    if (
      this.sharedStore?.enabled &&
      nowMs - this.lastSharedPullAttemptAt >= GerminiKeyManager.SHARED_PULL_TTL_MS
    ) {
      void this.hydrateSharedStatusIfAvailable(false);
    }
  }

  private async hydrateSharedStatusIfAvailable(force: boolean): Promise<boolean> {
    if (!this.sharedStore || !this.sharedStore.enabled) {
      this.sharedStorageStatus = "disabled";
      return false;
    }

    const nowMs = this.nowFn();
    if (
      !force &&
      nowMs - this.lastSharedPullAttemptAt < GerminiKeyManager.SHARED_RECOVERY_PULL_COOLDOWN_MS
    ) {
      return false;
    }

    if (this.sharedPullInFlight) {
      return this.sharedPullInFlight;
    }

    this.lastSharedPullAttemptAt = nowMs;
    this.sharedPullInFlight = (async () => {
      try {
        const entries = await this.sharedStore!.loadAll();
        const mergeNow = this.nowFn();
        let changed = false;

        for (const entry of entries) {
          const index = this.slotIndexById.get(entry.id);
          if (index === undefined) continue;
          const slot = this.slots[index];
          if (!slot.apiKey) continue;

          // Ignore stale cached metadata (never assume previously healthy keys stay healthy forever).
          if (
            entry.updatedAt <= 0 ||
            mergeNow - entry.updatedAt > GerminiKeyManager.SHARED_METADATA_TTL_MS
          ) {
            continue;
          }

          // Never overwrite fresher local runtime state with older shared metadata.
          if (slot.lastUpdatedAt > entry.updatedAt) {
            continue;
          }

          // Apply active remote cooldown if it is still in the future.
          if (entry.cooldownUntil > mergeNow) {
            if (slot.cooldownUntil < entry.cooldownUntil) {
              slot.cooldownUntil = entry.cooldownUntil;
              slot.lastFailureAt = entry.lastFailureAt ?? slot.lastFailureAt;
              slot.lastFailureCategory =
                entry.lastFailureCategory ?? slot.lastFailureCategory;
              slot.lastUpdatedAt = entry.updatedAt;
              changed = true;
            }
          } else if (
            slot.cooldownUntil > 0 &&
            slot.cooldownUntil <= mergeNow &&
            entry.lastSuccessAt !== null &&
            (slot.lastSuccessAt === null || entry.lastSuccessAt > slot.lastSuccessAt)
          ) {
            slot.cooldownUntil = 0;
            slot.lastSuccessAt = entry.lastSuccessAt;
            slot.lastUpdatedAt = entry.updatedAt;
            changed = true;
          }

          if (entry.lastSuccessAt !== null && (slot.lastSuccessAt === null || entry.lastSuccessAt > slot.lastSuccessAt)) {
            slot.lastSuccessAt = entry.lastSuccessAt;
          }
          if (entry.lastFailureAt !== null && (slot.lastFailureAt === null || entry.lastFailureAt > slot.lastFailureAt)) {
            slot.lastFailureAt = entry.lastFailureAt;
            slot.lastFailureCategory = entry.lastFailureCategory ?? slot.lastFailureCategory;
          }
        }

        if (changed) {
          this.recomputeReadinessPointers(mergeNow);
          this.prewarmPreferredClients(false);
        }

        this.sharedStorageStatus = "ready";
        this.lastSharedSyncAt = mergeNow;
        return changed;
      } catch {
        this.sharedStorageStatus = "unavailable";
        return false;
      } finally {
        this.sharedPullInFlight = null;
      }
    })();

    return this.sharedPullInFlight;
  }

  private buildSharedMetadataSnapshot(nowMs: number): GerminiSharedSlotMetadata[] {
    return this.slots.map((slot) => ({
      id: slot.id,
      status: this.getSlotStatus(slot, nowMs),
      cooldownUntil: slot.cooldownUntil > nowMs ? slot.cooldownUntil : 0,
      lastSuccessAt: slot.lastSuccessAt,
      lastFailureAt: slot.lastFailureAt,
      lastFailureCategory: slot.lastFailureCategory,
      successCount: slot.successCount,
      failureCount: slot.failureCount,
      rateLimitCount: slot.rateLimitCount,
      quotaCount: slot.quotaCount,
      avgLatencyMs:
        slot.latencySamples > 0
          ? Math.round(slot.latencyTotalMs / slot.latencySamples)
          : 0,
      updatedAt: slot.lastUpdatedAt || nowMs,
    }));
  }

  /**
   * Schedules an asynchronous, debounced write of safe metadata to shared storage.
   * NEVER awaited on the AI request hot path.
   */
  private scheduleSharedPersist(urgent: boolean): void {
    if (!this.sharedStore || !this.sharedStore.enabled) return;

    const nowMs = this.nowFn();
    if (
      !urgent &&
      nowMs - this.lastSharedHealthyPersistAt <
        GerminiKeyManager.SHARED_HEALTHY_PERSIST_INTERVAL_MS
    ) {
      return;
    }

    this.sharedPersistPending = true;
    if (this.sharedPersistTimer) {
      if (!urgent) return;
      clearTimeout(this.sharedPersistTimer);
      this.sharedPersistTimer = null;
    }

    const delayMs = urgent ? 150 : GerminiKeyManager.SHARED_PERSIST_DEBOUNCE_MS;
    const timer = setTimeout(() => {
      this.sharedPersistTimer = null;
      void this.flushSharedPersist();
    }, delayMs);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
    this.sharedPersistTimer = timer;
  }

  private async flushSharedPersist(): Promise<void> {
    if (!this.sharedStore || !this.sharedStore.enabled) return;
    if (this.sharedPersistInFlight || !this.sharedPersistPending) return;

    this.sharedPersistPending = false;
    this.sharedPersistInFlight = true;
    const nowMs = this.nowFn();

    try {
      const ok = await this.sharedStore.saveAll(
        this.buildSharedMetadataSnapshot(nowMs),
      );
      if (ok) {
        this.sharedStorageStatus = "ready";
        this.lastSharedSyncAt = nowMs;
        this.lastSharedHealthyPersistAt = nowMs;
      } else {
        this.sharedStorageStatus = "unavailable";
      }
    } catch {
      this.sharedStorageStatus = "unavailable";
    } finally {
      this.sharedPersistInFlight = false;
    }
  }

  /**
   * Synchronizes the 3 GERMINI environment variables without clearing healthy state.
   * Skips missing, blank, or duplicate key values cleanly.
   * Returns true if any slot key configuration changed.
   */
  public syncKeysFromEnv(force = false): boolean {
    const nowMs = this.nowFn();
    if (
      !force &&
      this.envBootstrapped &&
      this.configuredKeyCountCached > 0 &&
      nowMs - this.lastEnvSyncAt < GerminiKeyManager.ENV_SYNC_TTL_MS
    ) {
      return false;
    }

    const seenKeys = new Set<string>();
    let count = 0;
    let changed = false;

    for (const slot of this.slots) {
      const raw = this.readEnv(slot.envName)?.trim() ?? "";
      if (!raw || seenKeys.has(raw)) {
        if (slot.apiKey !== null) {
          slot.apiKey = null;
          slot.client = null;
          slot.lastUpdatedAt = nowMs;
          changed = true;
        }
        continue;
      }
      seenKeys.add(raw);
      count += 1;
      if (slot.apiKey !== raw) {
        const hadPreviousKey = slot.apiKey !== null;
        slot.apiKey = raw;
        slot.client = null;
        slot.cooldownUntil = 0;
        slot.consecutiveFailures = 0;
        slot.lastFailureCategory = null;
        // Leave lastUpdatedAt at 0 on initial boot so freshly restarted instances
        // can hydrate active shared cooldowns written moments before startup.
        if (hadPreviousKey) {
          slot.lastUpdatedAt = nowMs;
        }
        changed = true;
      }
    }

    if (count !== this.configuredKeyCountCached) {
      changed = true;
    }
    this.configuredKeyCountCached = count;
    this.lastEnvSyncAt = nowMs;
    this.envBootstrapped = true;

    if (changed) {
      this.recomputeReadinessPointers(nowMs);
    }
    return changed;
  }

  private getSlotStatus(slot: InternalSlotState, nowMs: number): GerminiKeyStatus {
    if (!slot.apiKey) return "missing";
    if (slot.cooldownUntil > nowMs) return "cooldown";
    if (slot.lastFailureAt !== null && slot.cooldownUntil > 0 && slot.cooldownUntil <= nowMs) {
      return "recovering";
    }
    return "healthy";
  }

  /**
   * Recomputes preferredSlotIndex, nextBackupSlotIndex, readyFallbackOrder, and
   * nextCooldownExpiryAt ONLY on state transitions or cooldown expiry — never on
   * normal steady-state AI requests.
   */
  private recomputeReadinessPointers(nowMs = this.nowFn()): void {
    const healthyIndices: number[] = [];
    const recoveringIndices: number[] = [];
    const chatMask = this.buildAllowedMask(CHAT_GERMINI_KEY_IDS);
    let earliestCooldownExpiry = 0;

    for (let i = 0; i < this.slots.length; i += 1) {
      const slot = this.slots[i];
      if (!slot.apiKey) continue;
      if (slot.cooldownUntil > nowMs) {
        if (earliestCooldownExpiry === 0 || slot.cooldownUntil < earliestCooldownExpiry) {
          earliestCooldownExpiry = slot.cooldownUntil;
        }
        continue;
      }
      if ((chatMask & (1 << i)) === 0) continue;
      if (slot.lastFailureAt !== null && slot.cooldownUntil > 0 && slot.cooldownUntil <= nowMs) {
        recoveringIndices.push(i);
      } else {
        healthyIndices.push(i);
      }
    }

    this.nextCooldownExpiryAt = earliestCooldownExpiry;

    if (healthyIndices.length === 0 && recoveringIndices.length === 0) {
      this.preferredSlotIndex = -1;
      this.nextBackupSlotIndex = -1;
      this.readyFallbackOrder = [];
      return;
    }

    if (recoveringIndices.length > 1) {
      recoveringIndices.sort(
        (a, b) => this.slots[a].cooldownUntil - this.slots[b].cooldownUntil,
      );
    }

    // Keep current preferred ChatPage key sticky if it is still healthy.
    if (
      this.preferredSlotIndex >= 0 &&
      healthyIndices.includes(this.preferredSlotIndex)
    ) {
      // keep sticky preferredSlotIndex
    } else if (healthyIndices.length > 0) {
      this.preferredSlotIndex = healthyIndices[0];
    } else {
      this.preferredSlotIndex = recoveringIndices[0];
    }

    // Build pre-sorted lightweight fallback cache for ChatPage (healthy first, then recovering)
    const fallbackOrder: number[] = [];
    for (let i = 0; i < healthyIndices.length; i += 1) {
      const idx = healthyIndices[i];
      if (idx !== this.preferredSlotIndex) fallbackOrder.push(idx);
    }
    for (let i = 0; i < recoveringIndices.length; i += 1) {
      const idx = recoveringIndices[i];
      if (idx !== this.preferredSlotIndex) fallbackOrder.push(idx);
    }

    this.readyFallbackOrder = fallbackOrder;
    this.nextBackupSlotIndex = fallbackOrder.length > 0 ? fallbackOrder[0] : -1;
  }

  private buildAllowedMask(allowedKeyIds?: readonly GerminiKeyId[]): number {
    if (!allowedKeyIds || allowedKeyIds.length === 0) {
      return this.allSlotsMask;
    }
    let mask = 0;
    for (let i = 0; i < allowedKeyIds.length; i += 1) {
      const idx = this.slotIndexById.get(allowedKeyIds[i]);
      if (idx !== undefined) {
        mask |= 1 << idx;
      }
    }
    return mask;
  }

  /**
   * O(1) cached read — never scans env vars or queries databases on normal requests.
   */
  public hasConfiguredKeys(): boolean {
    if (!this.envBootstrapped) {
      this.syncKeysFromEnv(true);
    }
    return this.configuredKeyCountCached > 0;
  }

  /**
   * O(1) cached read restricted strictly to the specified key slots.
   */
  public hasConfiguredKeysFor(allowedKeyIds: readonly GerminiKeyId[]): boolean {
    return this.getConfiguredKeyCountFor(allowedKeyIds) > 0;
  }

  /**
   * O(1) cached read — never scans env vars or queries databases on normal requests.
   */
  public getConfiguredKeyCount(): number {
    if (!this.envBootstrapped) {
      this.syncKeysFromEnv(true);
    }
    return this.configuredKeyCountCached;
  }

  /**
   * O(1) cached read counting configured keys strictly within the specified slots.
   */
  public getConfiguredKeyCountFor(allowedKeyIds: readonly GerminiKeyId[]): number {
    if (!this.envBootstrapped) {
      this.syncKeysFromEnv(true);
    }
    let count = 0;
    for (let i = 0; i < allowedKeyIds.length; i += 1) {
      const idx = this.slotIndexById.get(allowedKeyIds[i]);
      if (idx !== undefined && this.slots[idx]?.apiKey) {
        count += 1;
      }
    }
    return count;
  }

  public recordStreamTelemetry(sample: {
    ttftMs?: number;
    toolMs?: number;
    failoverMs?: number;
    streamed?: boolean;
  }): void {
    if (sample.streamed) {
      this.metrics.streamingRequests += 1;
    }
    if (typeof sample.ttftMs === "number" && Number.isFinite(sample.ttftMs) && sample.ttftMs >= 0) {
      this.metrics.ttftTotalMs += sample.ttftMs;
      this.metrics.ttftSamples += 1;
    }
    if (typeof sample.toolMs === "number" && Number.isFinite(sample.toolMs) && sample.toolMs >= 0) {
      this.metrics.toolTotalMs += sample.toolMs;
      this.metrics.toolSamples += 1;
    }
    if (
      typeof sample.failoverMs === "number" &&
      Number.isFinite(sample.failoverMs) &&
      sample.failoverMs > 0
    ) {
      this.metrics.failoverTotalMs += sample.failoverMs;
      this.metrics.failoverSamples += 1;
    }
  }

  private getOrCreateClient(slot: InternalSlotState): GoogleGenAI {
    if (!slot.apiKey) {
      throw new Error("GERMINI key is missing.");
    }
    if (!slot.client) {
      slot.client = this.createClientFn(slot.apiKey);
    }
    return slot.client;
  }

  /**
   * Allocation-free O(1) key selector using a 3-bit tried mask, an optional
   * allowed-slot bitmask, and pre-computed preferredSlotIndex + readyFallbackOrder.
   *
   * - Normal path: bitmask check + cooldown integer compare + inFlight compare.
   * - Concurrent burst (>= 2 in-flight on preferred): walks cached readyFallbackOrder.
   * - Strict isolation: slots outside allowedMask are NEVER returned.
   * - Cooldown expiry: recomputes pointers lazily ONLY when nowMs >= nextCooldownExpiryAt.
   */
  public selectNextSlotFast(
    triedMask: number,
    nowMs: number,
    allowedMask = this.allSlotsMask,
  ): number {
    if (this.nextCooldownExpiryAt > 0 && nowMs >= this.nextCooldownExpiryAt) {
      this.recomputeReadinessPointers(nowMs);
    }

    const excludedMask = triedMask | ~allowedMask;

    const pref = this.preferredSlotIndex;
    if (pref >= 0 && (excludedMask & (1 << pref)) === 0) {
      const slot = this.slots[pref];
      if (slot.apiKey && slot.cooldownUntil <= nowMs && slot.inFlight < 2) {
        return pref;
      }
    }

    let firstBusyEligible =
      pref >= 0 &&
      (excludedMask & (1 << pref)) === 0 &&
      this.slots[pref].apiKey !== null &&
      this.slots[pref].cooldownUntil <= nowMs
        ? pref
        : -1;

    const fallbacks = this.readyFallbackOrder;
    for (let i = 0; i < fallbacks.length; i += 1) {
      const idx = fallbacks[i];
      if ((excludedMask & (1 << idx)) !== 0) continue;
      const slot = this.slots[idx];
      if (!slot.apiKey || slot.cooldownUntil > nowMs) continue;
      if (slot.inFlight < 2) {
        return idx;
      }
      if (firstBusyEligible === -1) {
        firstBusyEligible = idx;
      }
    }

    // Direct lookup for isolated non-ChatPage slots (e.g. KEY 3 for AI Search)
    if (firstBusyEligible === -1) {
      for (let i = 0; i < this.slots.length; i += 1) {
        if ((excludedMask & (1 << i)) !== 0) continue;
        const slot = this.slots[i];
        if (!slot.apiKey || slot.cooldownUntil > nowMs) continue;
        if (slot.inFlight < 2) {
          return i;
        }
        firstBusyEligible = i;
      }
    }

    return firstBusyEligible;
  }

  /**
   * Backward-compatible Set wrapper delegating to selectNextSlotFast.
   */
  public pickNextEligibleSlot(tried: Set<number>): number {
    let mask = 0;
    for (const idx of tried) {
      mask |= 1 << idx;
    }
    return this.selectNextSlotFast(mask, this.nowFn());
  }

  public getPreferredClient(): GoogleGenAI | null {
    if (!this.envBootstrapped) {
      this.syncKeysFromEnv(true);
    }
    const slotIndex = this.selectNextSlotFast(0, this.nowFn());
    if (slotIndex >= 0) {
      return this.getOrCreateClient(this.slots[slotIndex]);
    }
    const firstConfigured = this.slots.find((slot) => Boolean(slot.apiKey));
    return firstConfigured ? this.getOrCreateClient(firstConfigured) : null;
  }

  public getPreferredClientFor(
    allowedKeyIds: readonly GerminiKeyId[],
  ): GoogleGenAI | null {
    if (!this.envBootstrapped) {
      this.syncKeysFromEnv(true);
    }
    const allowedMask = this.buildAllowedMask(allowedKeyIds);
    const slotIndex = this.selectNextSlotFast(0, this.nowFn(), allowedMask);
    if (slotIndex >= 0) {
      return this.getOrCreateClient(this.slots[slotIndex]);
    }
    for (let i = 0; i < this.slots.length; i += 1) {
      if ((allowedMask & (1 << i)) !== 0 && this.slots[i].apiKey) {
        return this.getOrCreateClient(this.slots[i]);
      }
    }
    return null;
  }

  /**
   * Executes a GERMINI operation through the centralized pool with proactive backup
   * readiness and fast automatic failover. Never retries non-rotatable request bugs.
   */
  public async runWithFailover<T>(options: {
    feature: GerminiFeature;
    timeoutMs?: number;
    deadlineAtMs?: number;
    maxAttempts?: number;
    allowedKeyIds?: readonly GerminiKeyId[];
    pinnedKeyId?: GerminiKeyId;
    signal?: AbortSignal;
    canFailover?: () => boolean;
    onAttemptEvent?: (event: GerminiAttemptEvent) => void;
    operation: (
      client: GoogleGenAI,
      context: { keyId: GerminiKeyId; attempt: number; signal: AbortSignal },
    ) => Promise<T>;
  }): Promise<{ value: T; meta: GerminiFailoverMeta }> {
    if (!this.envBootstrapped) {
      this.syncKeysFromEnv(true);
    }

    this.metrics.totalRequests += 1;
    const featureBucket = this.metrics.features[options.feature];
    featureBucket.requests += 1;

    const allowedMask = this.buildAllowedMask(options.allowedKeyIds);
    const pinnedSlotIndex = options.pinnedKeyId
      ? this.slots.findIndex((s) => s.id === options.pinnedKeyId)
      : -1;

    if (options.pinnedKeyId) {
      const pinnedSlot = pinnedSlotIndex >= 0 ? this.slots[pinnedSlotIndex] : null;
      if (!pinnedSlot || !pinnedSlot.apiKey) {
        this.metrics.failedRequests += 1;
        const missingLabel = pinnedSlot
          ? `${pinnedSlot.id} (${pinnedSlot.envName})`
          : options.pinnedKeyId;
        throw new GerminiPoolError(
          {
            category: "not_configured",
            shouldRotateKey: false,
            cooldownMs: 0,
            httpStatus: 503,
            userMessage: `BuzAid AI requires ${missingLabel}, but that key is not configured on the server.`,
          },
          0,
        );
      }
    }

    let eligibleConfiguredCount = 0;
    for (let i = 0; i < this.slots.length; i += 1) {
      if ((allowedMask & (1 << i)) !== 0 && this.slots[i].apiKey) {
        eligibleConfiguredCount += 1;
      }
    }

    if (eligibleConfiguredCount === 0) {
      this.metrics.failedRequests += 1;
      if (options.allowedKeyIds && options.allowedKeyIds.length > 0) {
        const expectedEnvNames = this.slots
          .filter((_, idx) => (allowedMask & (1 << idx)) !== 0)
          .map((s) => s.envName)
          .join(" or ");
        throw new GerminiPoolError(
          {
            category: "not_configured",
            shouldRotateKey: false,
            cooldownMs: 0,
            httpStatus: 503,
            userMessage: `BuzAid AI is not configured yet. Add ${expectedEnvNames || "GERMINI_API_KEY"} in your server environment variables.`,
          },
          0,
        );
      }
      throw new GerminiPoolError(
        classifyGerminiError(new Error("GERMINI_API_KEY not configured"), this.nowFn()),
        0,
      );
    }

    if (options.signal?.aborted) {
      this.metrics.failedRequests += 1;
      throw new GerminiPoolError(
        {
          category: "timeout",
          shouldRotateKey: false,
          cooldownMs: 0,
          httpStatus: 499,
          userMessage: "This request was cancelled before completing. Please try again.",
        },
        0,
      );
    }

    const maxAttempts = options.pinnedKeyId
      ? 1
      : Math.min(
          eligibleConfiguredCount,
          Math.max(1, options.maxAttempts ?? eligibleConfiguredCount),
        );
    let triedMask = 0;
    let lastClassified: ClassifiedGerminiError | null = null;
    let lastErrorDetails: SafeProviderErrorDetails | null = null;
    let attemptCount = 0;
    const quotaOrRateLimitKeys = new Set<GerminiKeyId>();
    let sharedQuotaSuspected = false;
    let transientRetryUsed = false;
    const requestStartedAt = this.nowFn();

    while (attemptCount < maxAttempts) {
      if (options.signal?.aborted) {
        this.metrics.failedRequests += 1;
        throw new GerminiPoolError(
          {
            category: "timeout",
            shouldRotateKey: false,
            cooldownMs: 0,
            httpStatus: 499,
            userMessage: "This request was cancelled before completing. Please try again.",
          },
          attemptCount,
        );
      }

      const nowBeforeAttempt = this.nowFn();
      let effectiveTimeoutMs = options.timeoutMs;
      if (typeof options.deadlineAtMs === "number") {
        const remainingMs = options.deadlineAtMs - nowBeforeAttempt;
        if (remainingMs <= 500) {
          lastClassified = lastClassified ?? {
            category: "timeout",
            shouldRotateKey: false,
            cooldownMs: 0,
            httpStatus: 504,
            userMessage:
              "BuzAid AI took too long to respond right now. Please try again in a moment.",
          };
          break;
        }
        effectiveTimeoutMs =
          typeof effectiveTimeoutMs === "number" && effectiveTimeoutMs > 0
            ? Math.min(effectiveTimeoutMs, remainingMs)
            : remainingMs;
      }

      const selectStart = this.highResNowMsFn();
      const slotIndex =
        pinnedSlotIndex >= 0
          ? pinnedSlotIndex
          : this.selectNextSlotFast(triedMask, nowBeforeAttempt, allowedMask);
      const selectUs = Math.max(0, (this.highResNowMsFn() - selectStart) * 1000);
      this.metrics.lastKeySelectionUs = selectUs;
      this.metrics.keySelectionTotalUs += selectUs;
      this.metrics.keySelectionSamples += 1;

      if (slotIndex === -1) {
        // Recovery hook: if all local keys appear unavailable, trigger a non-blocking
        // background refresh from shared storage in case another instance cleared cooldowns.
        if (triedMask === 0 && this.sharedStore?.enabled) {
          void this.hydrateSharedStatusIfAvailable(false);
        }
        break;
      }

      triedMask |= 1 << slotIndex;
      const slot = this.slots[slotIndex];
      const attemptNumber = attemptCount + 1;
      if (attemptCount > 0) {
        this.metrics.keySwitches += 1;
      }
      attemptCount = attemptNumber;

      const callStart = nowBeforeAttempt;
      slot.inFlight += 1;
      options.onAttemptEvent?.({
        keyId: slot.id,
        attempt: attemptNumber,
        outcome: "start",
      });

      try {
        const client = this.getOrCreateClient(slot);
        const value = await runWithAttemptControl({
          timeoutMs: effectiveTimeoutMs,
          externalSignal: options.signal,
          operation: (attemptSignal) =>
            options.operation(client, {
              keyId: slot.id,
              attempt: attemptNumber,
              signal: attemptSignal,
            }),
        });
        const completedAt = this.nowFn();
        const latencyMs = Math.max(0, completedAt - callStart);
        const wasRecovering = slot.cooldownUntil > 0;

        slot.cooldownUntil = 0;
        slot.consecutiveFailures = 0;
        slot.lastSuccessAt = completedAt;
        slot.lastUpdatedAt = completedAt;
        slot.successCount += 1;
        slot.latencyTotalMs += latencyMs;
        slot.latencySamples += 1;

        this.metrics.successfulRequests += 1;
        this.metrics.latencyTotalMs += latencyMs;
        this.metrics.latencySamples += 1;
        featureBucket.latencyTotalMs += latencyMs;
        featureBucket.latencySamples += 1;
        if (attemptNumber > 1) {
          const failoverMs = Math.max(0, callStart - requestStartedAt);
          this.metrics.failoverTotalMs += failoverMs;
          this.metrics.failoverSamples += 1;
        }

        // Only rebuild readiness pointers on state recovery or if preferred slot changed
        if (wasRecovering || this.preferredSlotIndex === -1) {
          this.recomputeReadinessPointers(completedAt);
        }
        this.scheduleSharedPersist(wasRecovering);

        options.onAttemptEvent?.({
          keyId: slot.id,
          attempt: attemptNumber,
          outcome: "success",
          latencyMs,
        });
        return {
          value,
          meta: {
            keyId: slot.id,
            attempt: attemptNumber,
            switched: attemptNumber > 1,
            latencyMs,
          },
        };
      } catch (error) {
        const nowMs = this.nowFn();
        const latencyMs = Math.max(0, nowMs - callStart);
        const errObj = error as { name?: string; message?: string; __afterFirstToken?: boolean } | null;

        // Caller/client cancelled this request — do NOT penalize the API key or rotate!
        if (
          options.signal?.aborted ||
          errObj?.message === "GERMINI_REQUEST_ABORTED"
        ) {
          options.onAttemptEvent?.({
            keyId: slot.id,
            attempt: attemptNumber,
            outcome: "aborted",
            latencyMs,
          });
          this.metrics.failedRequests += 1;
          throw new GerminiPoolError(
            {
              category: "timeout",
              shouldRotateKey: false,
              cooldownMs: 0,
              httpStatus: 499,
              userMessage: "This request was cancelled before completing. Please try again.",
            },
            attemptNumber,
          );
        }

        const slotSecrets = this.slots
          .map((s) => s.apiKey)
          .filter((k): k is string => Boolean(k));
        const errorDetails = extractSafeProviderErrorDetails(error, slotSecrets);
        const classified = classifyGerminiError(error, nowMs, slotSecrets);
        lastClassified = classified;
        lastErrorDetails = errorDetails;

        slot.lastFailureAt = nowMs;
        slot.lastFailureCategory = classified.category;
        slot.lastUpdatedAt = nowMs;
        slot.failureCount += 1;
        slot.consecutiveFailures += 1;

        if (classified.category === "rate_limit") {
          slot.rateLimitCount += 1;
          this.metrics.quotaAndRateLimitFailures += 1;
          quotaOrRateLimitKeys.add(slot.id);
        } else if (classified.category === "quota") {
          slot.quotaCount += 1;
          this.metrics.quotaAndRateLimitFailures += 1;
          quotaOrRateLimitKeys.add(slot.id);
        }

        // Detect likely shared Google Cloud project quota when multiple distinct keys
        // in the same pool fail with quota/rate-limit back-to-back in one request cycle.
        if (quotaOrRateLimitKeys.size >= 2) {
          sharedQuotaSuspected = true;
          this.lastSharedQuotaSuspectedAt = nowMs;
          console.warn("[BuzaidAI] shared_quota_suspected", {
            feature: options.feature,
            keysAffected: Array.from(quotaOrRateLimitKeys),
            note: "Multiple keys hit quota/rate-limit together; if they belong to the same Google Cloud project, rotating keys does not add extra quota.",
          });
        }

        const afterFirstToken = Boolean(errObj?.__afterFirstToken);
        const allowFailover =
          pinnedSlotIndex === -1 &&
          !afterFirstToken &&
          (options.canFailover ? options.canFailover() : true);
        const hasBudgetLeft =
          typeof options.deadlineAtMs !== "number" ||
          options.deadlineAtMs - nowMs > 2_000;

        if (
          pinnedSlotIndex === -1 &&
          classified.shouldRotateKey &&
          classified.cooldownMs > 0
        ) {
          slot.cooldownUntil = nowMs + classified.cooldownMs;
          // Immediately promote the pre-selected backup for subsequent concurrent requests
          this.recomputeReadinessPointers(nowMs);
          this.scheduleSharedPersist(true);
        }

        const diagnosticEventFields = {
          httpStatus: errorDetails.httpStatus,
          errorName: errorDetails.errorName,
          errorCode: errorDetails.errorCode,
          diagnosticMessage: errorDetails.redactedMessage,
          ...(sharedQuotaSuspected ? { sharedQuotaSuspected: true } : {}),
        };

        if (
          allowFailover &&
          hasBudgetLeft &&
          classified.shouldRotateKey &&
          classified.cooldownMs > 0 &&
          attemptCount < maxAttempts &&
          this.selectNextSlotFast(triedMask, nowMs, allowedMask) !== -1
        ) {
          options.onAttemptEvent?.({
            keyId: slot.id,
            attempt: attemptNumber,
            outcome: classified.category === "timeout" ? "timeout" : "failover",
            category: classified.category,
            latencyMs,
            cooldownMs: classified.cooldownMs,
            ...diagnosticEventFields,
          });
          continue;
        }

        // Single bounded jittered retry on transient blips for ChatPage when no backup key remains
        const isTransientRetryable =
          classified.category === "network" ||
          classified.category === "provider_transient" ||
          classified.category === "stream_error";
        const hasRetryBudget =
          typeof options.deadlineAtMs !== "number" ||
          options.deadlineAtMs - nowMs >= 5_000;
        if (
          options.feature === "business_chat" &&
          pinnedSlotIndex === -1 &&
          !afterFirstToken &&
          !transientRetryUsed &&
          allowFailover &&
          hasRetryBudget &&
          isTransientRetryable
        ) {
          transientRetryUsed = true;
          const backoffMs = 220 + Math.floor(Math.random() * 200);
          options.onAttemptEvent?.({
            keyId: slot.id,
            attempt: attemptNumber,
            outcome: "failover",
            category: classified.category,
            latencyMs,
            cooldownMs: backoffMs,
            ...diagnosticEventFields,
          });
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, backoffMs);
            options.signal?.addEventListener(
              "abort",
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true },
            );
          });
          // Retry this slot once cleanly
          triedMask &= ~(1 << slotIndex);
          slot.cooldownUntil = 0;
          attemptCount -= 1;
          continue;
        }

        options.onAttemptEvent?.({
          keyId: slot.id,
          attempt: attemptNumber,
          outcome: classified.category === "timeout" ? "timeout" : "failure",
          category: classified.category,
          latencyMs,
          ...diagnosticEventFields,
        });

        const finalClassified: ClassifiedGerminiError = sharedQuotaSuspected
          ? {
              ...classified,
              userMessage:
                "BuzAid AI reached its API quota limit across the configured keys. If both keys belong to the same project, switching keys will not add quota—please wait a moment or upgrade quota.",
            }
          : classified;

        // Non-rotatable error, exhausted budget, or streaming already emitted tokens to the client
        this.metrics.failedRequests += 1;
        throw new GerminiPoolError(
          finalClassified,
          attemptNumber,
          sharedQuotaSuspected,
          errorDetails,
        );
      } finally {
        slot.inFlight = Math.max(0, slot.inFlight - 1);
      }
    }

    this.metrics.failedRequests += 1;
    const nowAtFinish = this.nowFn();
    let earliestResetMs = 0;
    let hasDailyCooldown = false;
    for (let i = 0; i < this.slots.length; i += 1) {
      if ((allowedMask & (1 << i)) === 0) continue;
      const s = this.slots[i];
      if (!s.apiKey || s.cooldownUntil <= nowAtFinish) continue;
      if (earliestResetMs === 0 || s.cooldownUntil < earliestResetMs) {
        earliestResetMs = s.cooldownUntil;
      }
      if (s.lastFailureCategory === "quota") hasDailyCooldown = true;
    }

    const fallbackResetMs =
      earliestResetMs > nowAtFinish ? earliestResetMs : nowAtFinish + 60_000;
    const finalError: ClassifiedGerminiError =
      lastClassified ?? {
        category: hasDailyCooldown ? "quota" : "rate_limit",
        shouldRotateKey: false,
        cooldownMs: 0,
        httpStatus: 429,
        userMessage:
          "The AI assistant has temporarily reached its usage limit. Please try again later.",
        resetAt: new Date(fallbackResetMs).toISOString(),
        resetSource: "cooldown",
        retryAfterSeconds: Math.max(1, Math.ceil((fallbackResetMs - nowAtFinish) / 1000)),
      };
    throw new GerminiPoolError(
      finalError,
      attemptCount,
      sharedQuotaSuspected,
      lastErrorDetails,
    );
  }

  /**
   * Returns safe, admin-only health metrics with ZERO raw API key values or prefixes.
   */
  public getHealthSnapshot(): GerminiHealthSnapshot {
    if (!this.envBootstrapped) {
      this.syncKeysFromEnv(true);
    }
    const nowMs = this.nowFn();
    if (this.nextCooldownExpiryAt > 0 && nowMs >= this.nextCooldownExpiryAt) {
      this.recomputeReadinessPointers(nowMs);
    }

    let configuredKeyCount = 0;
    let eligibleKeyCount = 0;
    let cooldownKeyCount = 0;
    let prewarmedClientCount = 0;

    const keys: GerminiKeyHealthSnapshot[] = this.slots.map((slot, index) => {
      const configured = Boolean(slot.apiKey);
      const status = this.getSlotStatus(slot, nowMs);
      if (configured) configuredKeyCount += 1;
      if (status === "healthy" || status === "recovering") eligibleKeyCount += 1;
      if (status === "cooldown") cooldownKeyCount += 1;
      if (slot.client) prewarmedClientCount += 1;

      return {
        id: slot.id,
        configured,
        status,
        preferred: index === this.preferredSlotIndex,
        nextBackup: index === this.nextBackupSlotIndex,
        cooldownRemainingSeconds:
          status === "cooldown"
            ? Math.max(1, Math.ceil((slot.cooldownUntil - nowMs) / 1000))
            : 0,
        lastSuccessAt: slot.lastSuccessAt
          ? new Date(slot.lastSuccessAt).toISOString()
          : null,
        lastFailureAt: slot.lastFailureAt
          ? new Date(slot.lastFailureAt).toISOString()
          : null,
        lastFailureCategory: slot.lastFailureCategory,
        successCount: slot.successCount,
        failureCount: slot.failureCount,
        rateLimitCount: slot.rateLimitCount,
        quotaCount: slot.quotaCount,
        inFlight: slot.inFlight,
        avgLatencyMs:
          slot.latencySamples > 0
            ? Math.round(slot.latencyTotalMs / slot.latencySamples)
            : 0,
      };
    });

    const featureSnapshot = (feature: GerminiFeature): GerminiFeatureMetricsSnapshot => {
      const bucket = this.metrics.features[feature];
      return {
        requests: bucket.requests,
        avgLatencyMs:
          bucket.latencySamples > 0
            ? Math.round(bucket.latencyTotalMs / bucket.latencySamples)
            : 0,
      };
    };

    const avgKeySelectionUs =
      this.metrics.keySelectionSamples > 0
        ? Number(
            (this.metrics.keySelectionTotalUs / this.metrics.keySelectionSamples).toFixed(2),
          )
        : 0;

    return {
      totalRequests: this.metrics.totalRequests,
      successfulRequests: this.metrics.successfulRequests,
      failedRequests: this.metrics.failedRequests,
      keySwitches: this.metrics.keySwitches,
      quotaAndRateLimitFailures: this.metrics.quotaAndRateLimitFailures,
      avgResponseTimeMs:
        this.metrics.latencySamples > 0
          ? Math.round(this.metrics.latencyTotalMs / this.metrics.latencySamples)
          : 0,
      avgTtftMs:
        this.metrics.ttftSamples > 0
          ? Math.round(this.metrics.ttftTotalMs / this.metrics.ttftSamples)
          : 0,
      avgToolMs:
        this.metrics.toolSamples > 0
          ? Math.round(this.metrics.toolTotalMs / this.metrics.toolSamples)
          : 0,
      avgFailoverMs:
        this.metrics.failoverSamples > 0
          ? Math.round(this.metrics.failoverTotalMs / this.metrics.failoverSamples)
          : 0,
      avgKeySelectionUs,
      lastKeySelectionUs: Number(this.metrics.lastKeySelectionUs.toFixed(2)),
      keySelectionSamples: this.metrics.keySelectionSamples,
      streamingRequests: this.metrics.streamingRequests,
      featureMetrics: {
        business_chat: featureSnapshot("business_chat"),
        message_alert: featureSnapshot("message_alert"),
        ai_search: featureSnapshot("ai_search"),
        other: featureSnapshot("other"),
      },
      preferredKeyId:
        this.preferredSlotIndex >= 0
          ? this.slots[this.preferredSlotIndex].id
          : null,
      nextBackupKeyId:
        this.nextBackupSlotIndex >= 0
          ? this.slots[this.nextBackupSlotIndex].id
          : null,
      configuredKeyCount,
      eligibleKeyCount,
      cooldownKeyCount,
      prewarmedClientCount,
      initialized: this.initialized,
      initializedAt: this.initializedAt
        ? new Date(this.initializedAt).toISOString()
        : null,
      backgroundMaintenanceActive: this.maintenanceTimer !== null,
      lastBackgroundRefreshAt: this.lastBackgroundRefreshAt
        ? new Date(this.lastBackgroundRefreshAt).toISOString()
        : null,
      lastEnvSyncAt: this.lastEnvSyncAt
        ? new Date(this.lastEnvSyncAt).toISOString()
        : null,
      lastSharedSyncAt: this.lastSharedSyncAt
        ? new Date(this.lastSharedSyncAt).toISOString()
        : null,
      lastSharedQuotaSuspectedAt: this.lastSharedQuotaSuspectedAt
        ? new Date(this.lastSharedQuotaSuspectedAt).toISOString()
        : null,
      sharedStorageStatus: this.sharedStorageStatus,
      keys,
    };
  }
}

const globalForGermini = globalThis as typeof globalThis & {
  __buzaidGerminiManager?: GerminiKeyManager;
  __buzaidGerminiInitStarted?: boolean;
  __buzaidGerminiStoreAttached?: boolean;
};

function attachDefaultSharedStoreOnce(manager: GerminiKeyManager): void {
  if (globalForGermini.__buzaidGerminiStoreAttached) return;
  const hasSupabaseAdminEnv = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
        process.env.SUPABASE_SECRET_KEY?.trim()),
  );
  if (!hasSupabaseAdminEnv) {
    globalForGermini.__buzaidGerminiStoreAttached = true;
    return;
  }

  globalForGermini.__buzaidGerminiStoreAttached = true;
  void import("@/lib/ai/germini-status-store")
    .then(({ createSupabaseGerminiStatusStore }) => {
      const store = createSupabaseGerminiStatusStore();
      if (store.enabled) {
        manager.attachSharedStatusStore(store);
        manager.refreshExpiredStatus();
      }
    })
    .catch(() => {
      // Optional shared store failure must never break AI operations.
    });
}

export function getGerminiManager(): GerminiKeyManager {
  if (!globalForGermini.__buzaidGerminiManager) {
    globalForGermini.__buzaidGerminiManager = new GerminiKeyManager();
  }
  const manager = globalForGermini.__buzaidGerminiManager;
  if (!globalForGermini.__buzaidGerminiInitStarted) {
    globalForGermini.__buzaidGerminiInitStarted = true;
    attachDefaultSharedStoreOnce(manager);
    void manager.initializeInBackground({ startMaintenance: true });
  }
  return manager;
}

/**
 * Explicitly warms and starts background maintenance for the centralized singleton
 * (called from Next.js server startup hook `instrumentation.ts`).
 * Safe and idempotent to call multiple times.
 */
export function initializeGerminiManagerInBackground(): Promise<void> {
  const manager = getGerminiManager();
  return manager.initializeInBackground({ startMaintenance: true });
}
