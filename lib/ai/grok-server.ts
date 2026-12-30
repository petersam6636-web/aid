import "server-only";

/**
 * Isolated xAI Grok provider manager for BuzAid ChatPage ONLY.
 *
 * Separation guarantee:
 * - Reads strictly XAI_API_KEY (and optional XAI_MODEL / XAI_BASE_URL / XAI_TIMEOUT_MS).
 * - Never reads or touches GERMINI_API_KEY..GERMINI_API_KEY7.
 * - Never imports gemini-server.ts or germini-manager.ts.
 * - Never exposes API secrets in responses, logs, or client bundles.
 */

export const DEFAULT_GROK_MODEL = "grok-4.3";
export const DEFAULT_GROK_FAST_MODEL = "grok-4.3";
export const DEFAULT_GROK_REASONING_MODEL = "grok-4.7";
export const DEFAULT_XAI_BASE_URL = "https://api.x.ai/v1";
const DEFAULT_CONNECT_TIMEOUT_MS = 45_000;
const MIN_TIMEOUT_MS = 5_000;
const MAX_TIMEOUT_MS = 120_000;

export type GrokErrorCategory =
  | "not_configured"
  | "auth_key"
  | "quota"
  | "rate_limit"
  | "invalid_request"
  | "timeout"
  | "stream_error"
  | "network"
  | "provider_transient"
  | "app_error"
  | "unknown";

export type SafeGrokErrorDetails = {
  errorName: string;
  httpStatus: number | null;
  errorCode: string | null;
  causeName: string | null;
  causeCode: string | null;
  redactedMessage: string;
  combinedUpper: string;
};

export type ClassifiedGrokError = {
  category: GrokErrorCategory;
  httpStatus: number;
  retryable: boolean;
  userMessage: string;
};

export type XaiChatMessage =
  | {
      role: "system" | "user";
      content: string;
    }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: XaiToolCall[];
    }
  | {
      role: "tool";
      tool_call_id: string;
      content: string;
    };

export type XaiToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

export type XaiToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type BuzaidRawToolDefinition = {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type GrokStreamRoundResult = {
  content: string;
  toolCalls: XaiToolCall[];
  finishReason: string | null;
  emittedText: boolean;
  latencyMs: number;
  model: string;
};

export type GrokMetricsSnapshot = {
  configured: boolean;
  defaultModel: string;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  rateLimitFailures: number;
  avgLatencyMs: number;
  avgTtftMs: number;
  avgToolMs: number;
  streamingRequests: number;
};

export class GrokProviderError extends Error {
  category: GrokErrorCategory;
  httpStatus: number;
  retryable: boolean;
  userMessage: string;
  details: SafeGrokErrorDetails;

  constructor(
    classified: ClassifiedGrokError,
    details: SafeGrokErrorDetails,
  ) {
    super(classified.userMessage);
    this.name = "GrokProviderError";
    this.category = classified.category;
    this.httpStatus = classified.httpStatus;
    this.retryable = classified.retryable;
    this.userMessage = classified.userMessage;
    this.details = details;
  }
}

type GrokKeyShape = {
  length: number;
  startsWithXai: boolean;
  looksLikeGeminiKey: boolean;
  strippedQuotes: boolean;
  strippedBearer: boolean;
  strippedAssignment: boolean;
};

type GrokConfig = {
  apiKey: string;
  keyShape: GrokKeyShape;
  defaultModel: string;
  baseUrl: string;
  timeoutMs: number;
  reasoningEffort: "none" | "low" | "medium" | "high" | null;
};

type GrokRuntimeState = {
  cachedKeyFingerprint: string;
  config: GrokConfig;
  metrics: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    rateLimitFailures: number;
    latencyTotalMs: number;
    latencySamples: number;
    ttftTotalMs: number;
    ttftSamples: number;
    toolTotalMs: number;
    toolSamples: number;
    streamingRequests: number;
  };
};

const EMPTY_KEY_SHAPE: GrokKeyShape = {
  length: 0,
  startsWithXai: false,
  looksLikeGeminiKey: false,
  strippedQuotes: false,
  strippedBearer: false,
  strippedAssignment: false,
};

const globalForGrok = globalThis as typeof globalThis & {
  __buzaidGrokState?: GrokRuntimeState;
};

function getGrokState(): GrokRuntimeState {
  if (!globalForGrok.__buzaidGrokState) {
    globalForGrok.__buzaidGrokState = {
      cachedKeyFingerprint: "",
      config: {
        apiKey: "",
        keyShape: EMPTY_KEY_SHAPE,
        defaultModel: DEFAULT_GROK_MODEL,
        baseUrl: DEFAULT_XAI_BASE_URL,
        timeoutMs: DEFAULT_CONNECT_TIMEOUT_MS,
        reasoningEffort: null,
      },
      metrics: {
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        rateLimitFailures: 0,
        latencyTotalMs: 0,
        latencySamples: 0,
        ttftTotalMs: 0,
        ttftSamples: 0,
        toolTotalMs: 0,
        toolSamples: 0,
        streamingRequests: 0,
      },
    };
  }
  return globalForGrok.__buzaidGrokState;
}

function sanitizeBaseUrl(raw: string | undefined): string {
  const candidate = raw?.trim();
  if (!candidate) return DEFAULT_XAI_BASE_URL;
  try {
    const parsed = new URL(candidate);
    const isLoopback =
      parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
    const allowHttp = isLoopback && process.env.NODE_ENV !== "production";
    if (parsed.protocol !== "https:" && !(allowHttp && parsed.protocol === "http:")) {
      return DEFAULT_XAI_BASE_URL;
    }
    return candidate.replace(/\/chat\/completions\/?$/i, "").replace(/\/+$/, "");
  } catch {
    return DEFAULT_XAI_BASE_URL;
  }
}

export function sanitizeXaiApiKey(raw: string | undefined): {
  apiKey: string;
  keyShape: GrokKeyShape;
} {
  let cleaned = (raw ?? "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\r\n]+/g, "")
    .trim();

  let strippedAssignment = false;
  let strippedQuotes = false;
  let strippedBearer = false;

  if (/^XAI_API_KEY\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^XAI_API_KEY\s*=/i, "").trim();
    strippedAssignment = true;
  }

  if (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
    strippedQuotes = true;
  }

  if (/^Bearer\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^Bearer\s+/i, "").trim();
    strippedBearer = true;
  }

  return {
    apiKey: cleaned,
    keyShape: {
      length: cleaned.length,
      startsWithXai: cleaned.startsWith("xai-"),
      looksLikeGeminiKey: cleaned.startsWith("AIza"),
      strippedQuotes,
      strippedBearer,
      strippedAssignment,
    },
  };
}

function parseTimeoutMs(raw: string | undefined): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_CONNECT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(parsed)));
}

function parseReasoningEffort(
  raw: string | undefined,
): "none" | "low" | "medium" | "high" | null {
  const normalized = raw?.trim().toLowerCase();
  if (
    normalized === "none" ||
    normalized === "low" ||
    normalized === "medium" ||
    normalized === "high"
  ) {
    return normalized;
  }
  return null;
}

/**
 * Reuses parsed server configuration in memory while automatically picking up
 * secret/model updates when environment variables change.
 */
export function resolveGrokConfig(): GrokConfig {
  const state = getGrokState();
  const { apiKey, keyShape } = sanitizeXaiApiKey(process.env.XAI_API_KEY);
  const rawModel = process.env.XAI_MODEL?.trim() ?? "";
  const defaultModel =
    rawModel && rawModel.length <= 100 && /^[A-Za-z0-9._-]+$/.test(rawModel)
      ? rawModel
      : DEFAULT_GROK_MODEL;
  const baseUrl = sanitizeBaseUrl(process.env.XAI_BASE_URL);
  const timeoutMs = parseTimeoutMs(process.env.XAI_TIMEOUT_MS);
  const reasoningEffort = parseReasoningEffort(process.env.XAI_REASONING_EFFORT);

  // Cheap length/prefix/suffix fingerprint avoids storing raw secrets in extra keys
  const fingerprint = `${apiKey.length}:${apiKey.slice(0, 4)}:${apiKey.slice(-4)}|${defaultModel}|${baseUrl}|${timeoutMs}|${reasoningEffort ?? ""}`;
  if (state.cachedKeyFingerprint !== fingerprint) {
    state.cachedKeyFingerprint = fingerprint;
    state.config = {
      apiKey,
      keyShape,
      defaultModel,
      baseUrl,
      timeoutMs,
      reasoningEffort,
    };
  }
  return state.config;
}

export function hasGrokConfig(): boolean {
  return resolveGrokConfig().apiKey.length > 0;
}

export function getDefaultGrokModel(): string {
  return resolveGrokConfig().defaultModel;
}

/**
 * Resolves a requested model choice safely for the xAI ChatPage.
 * If server env XAI_MODEL is explicitly set, honor it as the default when no
 * explicit valid Grok model was chosen; otherwise fall back to DEFAULT_GROK_MODEL.
 */
export function resolveEffectiveGrokModel(requestedModel?: unknown): string {
  const serverDefault = getDefaultGrokModel();
  if (typeof requestedModel !== "string") return serverDefault;
  const trimmed = requestedModel.trim();
  if (trimmed === "grok-4.7") return DEFAULT_GROK_REASONING_MODEL;
  if (trimmed === "grok-4.3") {
    return serverDefault;
  }
  return serverDefault;
}

export function convertBuzaidToolsToXaiTools(
  tools: readonly BuzaidRawToolDefinition[],
): XaiToolDefinition[] {
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

export function redactGrokSecrets(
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
    .replace(/xai-[0-9A-Za-z_-]{12,}/g, "[REDACTED_KEY]")
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, "[REDACTED_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9._\-~+/=]+/gi, "Bearer [REDACTED]")
    .replace(/x-api-key["']?\s*[:=]\s*["']?[^\s"',}]+/gi, "x-api-key=[REDACTED]")
    .replace(/\s+/g, " ")
    .trim();
  return out.length > 260 ? `${out.slice(0, 257)}...` : out;
}

function tryParseErrorJson(body: unknown): {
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
    const status =
      typeof inner.status === "number" && Number.isFinite(inner.status)
        ? inner.status
        : typeof inner.code === "number" &&
            Number.isFinite(inner.code) &&
            inner.code >= 100 &&
            inner.code <= 599
          ? inner.code
          : null;
    const code =
      typeof inner.code === "string" && inner.code.trim()
        ? inner.code.trim()
        : typeof inner.type === "string" && inner.type.trim()
          ? inner.type.trim()
          : null;
    const message =
      typeof inner.message === "string" && inner.message.trim()
        ? inner.message.trim()
        : typeof parsed.error === "string" && parsed.error.trim()
          ? parsed.error.trim()
          : typeof parsed.detail === "string" && parsed.detail.trim()
            ? parsed.detail.trim()
            : null;
    return { status, code, message };
  } catch {
    return { status: null, code: null, message: null };
  }
}

export function extractSafeGrokErrorDetails(
  error: unknown,
  extraSecrets: readonly string[] = [],
): SafeGrokErrorDetails {
  const configuredKey = resolveGrokConfig().apiKey;
  const secrets = configuredKey ? [...extraSecrets, configuredKey] : extraSecrets;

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

    const statusCandidate = record.status ?? record.statusCode;
    if (
      httpStatus === null &&
      typeof statusCandidate === "number" &&
      Number.isFinite(statusCandidate) &&
      statusCandidate >= 100 &&
      statusCandidate <= 599
    ) {
      httpStatus = statusCandidate;
    }

    if (typeof record.code === "string" && record.code.trim()) {
      const codeStr = record.code.trim();
      codes.push(codeStr);
      if (depth === 0 && !primaryCode) primaryCode = codeStr;
      else if (depth > 0 && !causeCode) causeCode = codeStr;
    } else if (typeof record.code === "number" && Number.isFinite(record.code)) {
      const codeStr = String(record.code);
      codes.push(codeStr);
      if (depth === 0 && !primaryCode) primaryCode = codeStr;
      else if (depth > 0 && !causeCode) causeCode = codeStr;
    }

    const bodyInfo = tryParseErrorJson(record.body);
    if (httpStatus === null && bodyInfo.status !== null) {
      httpStatus = bodyInfo.status;
    }
    if (bodyInfo.code) {
      codes.push(bodyInfo.code);
      if (depth === 0 && !primaryCode) primaryCode = bodyInfo.code;
    }
    // Prefer the real upstream provider message over our generic "HTTP XXX" wrapper
    if (bodyInfo.message) {
      messages.push(bodyInfo.message);
    } else if (typeof record.body === "string" && record.body.trim() && !record.body.trim().startsWith("<")) {
      messages.push(record.body.trim().slice(0, 260));
    }

    if (typeof record.message === "string" && record.message.trim()) {
      messages.push(record.message.trim());
    }

    current = record.cause;
  }

  const redactedMessage = redactGrokSecrets(
    messages.find((m) => m.length > 0) ?? "",
    secrets,
  );
  const combinedUpper = [
    ...names,
    ...codes,
    ...messages.map((m) => redactGrokSecrets(m, secrets)),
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

export function classifyGrokError(
  error: unknown,
  extraSecrets: readonly string[] = [],
): ClassifiedGrokError {
  if (error instanceof GrokProviderError) {
    return {
      category: error.category,
      httpStatus: error.httpStatus,
      retryable: error.retryable,
      userMessage: error.userMessage,
    };
  }

  const details = extractSafeGrokErrorDetails(error, extraSecrets);
  const status = details.httpStatus;
  const upper = details.combinedUpper;
  const errorName = details.errorName;

  if (
    upper.includes("XAI_API_KEY") ||
    upper.includes("NOT CONFIGURED")
  ) {
    return {
      category: "not_configured",
      httpStatus: 503,
      retryable: false,
      userMessage:
        "BuzAid ai is not connected yet because XAI_API_KEY is not configured on the server. Add XAI_API_KEY in your deployment environment variables or Settings > Secrets.",
    };
  }

  if (
    status === 402 ||
    upper.includes("INSUFFICIENT_CREDITS") ||
    upper.includes("NO CREDITS") ||
    upper.includes("ANY CREDITS") ||
    upper.includes("CREDIT BALANCE") ||
    upper.includes("PURCHASE CREDITS") ||
    upper.includes("LICENSES") ||
    upper.includes("SPENDING LIMIT") ||
    upper.includes("DAILY LIMIT") ||
    upper.includes("QUOTA") ||
    upper.includes("BILLING")
  ) {
    return {
      category: "quota",
      httpStatus: status ?? 429,
      retryable: false,
      userMessage:
        `BuzAid ai cannot run because the xAI account has no available credits or hit a billing limit${status ? ` (HTTP ${status})` : ""}. Please check billing/credits in the xAI Console.`,
    };
  }

  if (
    status === 429 ||
    upper.includes("RATE_LIMIT") ||
    upper.includes("RATE LIMIT") ||
    upper.includes("TOO MANY REQUESTS")
  ) {
    return {
      category: "rate_limit",
      httpStatus: 429,
      retryable: true,
      userMessage:
        "BuzAid ai is receiving too many requests right now. Please wait a moment and tap Retry.",
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    upper.includes("INVALID_API_KEY") ||
    upper.includes("INCORRECT API KEY") ||
    upper.includes("INVALID API KEY") ||
    upper.includes("NO CREDENTIALS") ||
    upper.includes("UNAUTHORIZED") ||
    upper.includes("UNAUTHENTICATED") ||
    upper.includes("AUTHENTICATION") ||
    upper.includes("PERMISSION DENIED") ||
    upper.includes("FORBIDDEN")
  ) {
    const keyShape = resolveGrokConfig().keyShape;
    const statusLabel = status ? `HTTP ${status}` : "auth error";
    const keyHint = keyShape.looksLikeGeminiKey
      ? " It looks like a Gemini key (AIza...) was placed in XAI_API_KEY — please replace it with an xAI key from console.x.ai."
      : "";
    const userMessage =
      status === 403
        ? `Access to the AI service was denied (${statusLabel}). Please check your xAI team permissions, credits, and model access for XAI_API_KEY.${keyHint}`
        : `BuzAid ai could not authenticate with XAI_API_KEY (${statusLabel}). Confirm the key is active in console.x.ai and saved without quotes or "Bearer ".${keyHint}`;
    return {
      category: "auth_key",
      httpStatus: status ?? 503,
      retryable: false,
      userMessage,
    };
  }

  if (
    status === 400 ||
    status === 404 ||
    status === 422 ||
    upper.includes("MODEL NOT FOUND") ||
    upper.includes("DOES NOT EXIST") ||
    upper.includes("UNSUPPORTED MODEL") ||
    upper.includes("INVALID_REQUEST")
  ) {
    const isModelIssue =
      status === 404 ||
      upper.includes("MODEL") && (upper.includes("NOT FOUND") || upper.includes("DOES NOT EXIST") || upper.includes("UNSUPPORTED"));
    return {
      category: "invalid_request",
      httpStatus: status === 404 ? 404 : 400,
      retryable: false,
      userMessage: isModelIssue
        ? "The configured AI model is currently unavailable. Please choose another model in AI Settings."
        : "BuzAid ai rejected this request format. Please try again or simplify your message.",
    };
  }

  if (
    status === 408 ||
    status === 504 ||
    errorName === "TimeoutError" ||
    upper.includes("TIMEOUT") ||
    upper.includes("TIMED OUT") ||
    upper.includes("ETIMEDOUT")
  ) {
    return {
      category: "timeout",
      httpStatus: 504,
      retryable: true,
      userMessage:
        "BuzAid ai took too long to respond right now. Please tap Retry to try again.",
    };
  }

  if (
    errorName === "GrokStreamError" ||
    upper.includes("INCOMPLETE STREAM") ||
    upper.includes("STREAM ENDED") ||
    upper.includes("STREAM_ERROR")
  ) {
    return {
      category: "stream_error",
      httpStatus: 502,
      retryable: true,
      userMessage:
        "The AI response stream was interrupted before finishing. Please tap Retry to try again.",
    };
  }

  if (
    upper.includes("ECONNRESET") ||
    upper.includes("ECONNREFUSED") ||
    upper.includes("ENOTFOUND") ||
    upper.includes("EAI_AGAIN") ||
    upper.includes("UND_ERR_") ||
    upper.includes("FETCH FAILED") ||
    upper.includes("SOCKET HANG UP") ||
    upper.includes("NETWORK ERROR") ||
    upper.includes("TERMINATED")
  ) {
    return {
      category: "network",
      httpStatus: 503,
      retryable: true,
      userMessage:
        "Could not reach the AI service due to a network interruption. Please tap Retry in a moment.",
    };
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    upper.includes("OVERLOADED") ||
    upper.includes("SERVICE UNAVAILABLE")
  ) {
    return {
      category: "provider_transient",
      httpStatus: 503,
      retryable: true,
      userMessage:
        "BuzAid ai is temporarily busy right now. Please tap Retry in a moment.",
    };
  }

  if (
    errorName === "TypeError" ||
    errorName === "ReferenceError" ||
    errorName === "SyntaxError" ||
    errorName === "RangeError" ||
    errorName === "URIError"
  ) {
    return {
      category: "app_error",
      httpStatus: 500,
      retryable: false,
      userMessage:
        "BuzAid ai hit an unexpected app error while processing this message. Please tap Retry.",
    };
  }

  return {
    category: "unknown",
    httpStatus: status ?? 502,
    retryable: true,
    userMessage:
      "BuzAid ai could not complete this request right now. Please tap Retry to try again.",
  };
}

function createAbortLinkedSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): {
  signal: AbortSignal;
  isTimedOut: () => boolean;
  resetIdleTimer: () => void;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const armTimer = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      const err = new Error(`Grok request timed out after ${timeoutMs}ms`);
      err.name = "TimeoutError";
      controller.abort(err);
    }, timeoutMs);
  };

  const onExternalAbort = () => {
    if (timer) clearTimeout(timer);
    controller.abort(externalSignal?.reason ?? new Error("CLIENT_DISCONNECTED"));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  armTimer();

  return {
    signal: controller.signal,
    isTimedOut: () => timedOut,
    resetIdleTimer: armTimer,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

/**
 * Executes one streaming Chat Completions round against xAI's official API
 * (`POST {baseUrl}/chat/completions` with `stream: true`).
 * Accumulates incremental tool call argument fragments safely and reports
 * text deltas immediately via `onTextDelta`.
 */
export async function streamGrokChatCompletion(options: {
  model: string;
  messages: XaiChatMessage[];
  tools?: XaiToolDefinition[];
  signal?: AbortSignal;
  onTextDelta: (delta: string) => void;
}): Promise<GrokStreamRoundResult> {
  const config = resolveGrokConfig();
  const state = getGrokState();
  state.metrics.totalRequests += 1;

  if (!config.apiKey) {
    state.metrics.failedRequests += 1;
    const rawErr = new Error("XAI_API_KEY is not configured");
    const details = extractSafeGrokErrorDetails(rawErr);
    throw new GrokProviderError(classifyGrokError(rawErr), details);
  }

  const startedAt = Date.now();
  const linked = createAbortLinkedSignal(options.signal, config.timeoutMs);

  const payload: Record<string, unknown> = {
    model: options.model,
    messages: options.messages,
    stream: true,
    temperature: 0.3,
  };
  if (options.tools && options.tools.length > 0) {
    payload.tools = options.tools;
    payload.tool_choice = "auto";
  }
  if (config.reasoningEffort) {
    payload.reasoning_effort = config.reasoningEffort;
  }

  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(payload),
      signal: linked.signal,
    });
  } catch (error) {
    const wasExternalAbort = Boolean(options.signal?.aborted) && !linked.isTimedOut();
    linked.cleanup();
    if (wasExternalAbort) {
      throw error;
    }
    state.metrics.failedRequests += 1;
    const errToClassify = linked.isTimedOut()
      ? Object.assign(new Error("AI request timed out"), { name: "TimeoutError" })
      : error;
    const details = extractSafeGrokErrorDetails(errToClassify, [config.apiKey]);
    const classified = classifyGrokError(errToClassify, [config.apiKey]);
    if (classified.category === "rate_limit") state.metrics.rateLimitFailures += 1;
    throw new GrokProviderError(classified, details);
  }

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    const contentType = response.headers.get("content-type") ?? "";
    linked.cleanup();
    state.metrics.failedRequests += 1;
    const httpErr = Object.assign(
      new Error(`xAI API returned HTTP ${response.status}`),
      {
        name: "GrokHttpError",
        status: response.status,
        body: errorBody,
      },
    );
    const details = extractSafeGrokErrorDetails(httpErr, [config.apiKey]);
    const classified = classifyGrokError(httpErr, [config.apiKey]);
    if (classified.category === "rate_limit") state.metrics.rateLimitFailures += 1;

    // Safe server-side diagnostics (never logs API key values or customer data)
    console.error("[BuzaidAI][xAI] upstream_http_error", {
      httpStatus: response.status,
      category: classified.category,
      errorCode: details.errorCode,
      contentType,
      baseUrl: config.baseUrl,
      endpoint: "/chat/completions",
      model: options.model,
      keyLength: config.keyShape.length,
      startsWithXai: config.keyShape.startsWithXai,
      looksLikeGeminiKey: config.keyShape.looksLikeGeminiKey,
      strippedQuotes: config.keyShape.strippedQuotes,
      strippedBearer: config.keyShape.strippedBearer,
      strippedAssignment: config.keyShape.strippedAssignment,
      diagnosticMessage: details.redactedMessage,
    });

    throw new GrokProviderError(classified, details);
  }

  if (!response.body) {
    linked.cleanup();
    state.metrics.failedRequests += 1;
    const streamErr = Object.assign(
      new Error("Incomplete stream: empty response body from xAI API"),
      { name: "GrokStreamError" },
    );
    throw new GrokProviderError(
      classifyGrokError(streamErr, [config.apiKey]),
      extractSafeGrokErrorDetails(streamErr, [config.apiKey]),
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let emittedText = false;
  let finishReason: string | null = null;
  let receivedDoneSentinel = false;
  let receivedAnyChunk = false;

  const toolCallsByIndex = new Map<
    number,
    { id: string; name: string; args: string }
  >();

  const processDataPayload = (dataStr: string) => {
    const trimmed = dataStr.trim();
    if (!trimmed) return;
    if (trimmed === "[DONE]") {
      receivedDoneSentinel = true;
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }

    receivedAnyChunk = true;

    if (parsed.error && typeof parsed.error === "object") {
      const errObj = parsed.error as Record<string, unknown>;
      const streamApiErr = Object.assign(
        new Error(
          typeof errObj.message === "string" && errObj.message.trim()
            ? errObj.message.trim()
            : "xAI stream returned an error",
        ),
        {
          name: "GrokStreamApiError",
          code:
            typeof errObj.code === "string" || typeof errObj.code === "number"
              ? errObj.code
              : typeof errObj.type === "string"
                ? errObj.type
                : undefined,
          status:
            typeof errObj.status === "number" ? errObj.status : undefined,
        },
      );
      throw streamApiErr;
    }

    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    if (!first) return;

    if (typeof first.finish_reason === "string" && first.finish_reason) {
      finishReason = first.finish_reason;
    }

    const delta =
      first.delta && typeof first.delta === "object"
        ? (first.delta as Record<string, unknown>)
        : null;
    if (!delta) return;

    if (typeof delta.content === "string" && delta.content.length > 0) {
      content += delta.content;
      emittedText = true;
      options.onTextDelta(delta.content);
    }

    if (Array.isArray(delta.tool_calls)) {
      for (const rawTc of delta.tool_calls) {
        if (!rawTc || typeof rawTc !== "object") continue;
        const tc = rawTc as Record<string, unknown>;
        const idx = typeof tc.index === "number" ? tc.index : 0;
        const existing = toolCallsByIndex.get(idx) ?? {
          id: "",
          name: "",
          args: "",
        };
        if (typeof tc.id === "string" && tc.id) {
          existing.id = tc.id;
        }
        const fn =
          tc.function && typeof tc.function === "object"
            ? (tc.function as Record<string, unknown>)
            : null;
        if (fn) {
          if (typeof fn.name === "string" && fn.name) {
            existing.name += fn.name;
          }
          if (typeof fn.arguments === "string" && fn.arguments) {
            existing.args += fn.arguments;
          }
        }
        toolCallsByIndex.set(idx, existing);
      }
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        if (buffer.trim()) {
          const normalized = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
          for (const line of normalized.split("\n")) {
            if (line.startsWith("data:")) {
              processDataPayload(line.slice(5));
            }
          }
        }
        break;
      }

      linked.resetIdleTimer();
      buffer += decoder.decode(value, { stream: true });
      const normalized = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      const blocks = normalized.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        if (!block.trim()) continue;
        for (const line of block.split("\n")) {
          if (line.startsWith(":")) continue;
          if (line.startsWith("data:")) {
            processDataPayload(line.slice(5));
          }
        }
      }
    }

    const toolCalls: XaiToolCall[] = Array.from(toolCallsByIndex.entries())
      .sort(([a], [b]) => a - b)
      .filter(([, entry]) => entry.name.trim().length > 0)
      .map(([idx, entry]) => ({
        id: entry.id || `call_${idx}_${Date.now().toString(36)}`,
        type: "function",
        function: {
          name: entry.name.trim(),
          arguments: entry.args.trim() || "{}",
        },
      }));

    if (
      !options.signal?.aborted &&
      !emittedText &&
      toolCalls.length === 0 &&
      (!receivedAnyChunk || (!receivedDoneSentinel && !finishReason))
    ) {
      const streamErr = Object.assign(
        new Error(
          !receivedAnyChunk
            ? "Stream ended with no response chunks from xAI API"
            : "Incomplete stream: ended before completion marker",
        ),
        { name: "GrokStreamError" },
      );
      throw streamErr;
    }

    const latencyMs = Math.max(0, Date.now() - startedAt);
    state.metrics.successfulRequests += 1;
    state.metrics.latencyTotalMs += latencyMs;
    state.metrics.latencySamples += 1;

    return {
      content,
      toolCalls,
      finishReason,
      emittedText,
      latencyMs,
      model: options.model,
    };
  } catch (error) {
    const wasExternalAbort = Boolean(options.signal?.aborted) && !linked.isTimedOut();
    if (wasExternalAbort) {
      throw error;
    }
    state.metrics.failedRequests += 1;
    const errToClassify = linked.isTimedOut()
      ? Object.assign(new Error("AI response stream timed out"), { name: "TimeoutError" })
      : error;
    const details = extractSafeGrokErrorDetails(errToClassify, [config.apiKey]);
    const classified = classifyGrokError(errToClassify, [config.apiKey]);
    if (classified.category === "rate_limit") state.metrics.rateLimitFailures += 1;
    throw new GrokProviderError(classified, details);
  } finally {
    linked.cleanup();
    void reader.cancel().catch(() => {});
  }
}

export function recordGrokStreamTelemetry(sample: {
  ttftMs?: number;
  toolMs?: number;
  streamed?: boolean;
}): void {
  const { metrics } = getGrokState();
  if (typeof sample.ttftMs === "number" && Number.isFinite(sample.ttftMs)) {
    metrics.ttftTotalMs += Math.max(0, sample.ttftMs);
    metrics.ttftSamples += 1;
  }
  if (typeof sample.toolMs === "number" && Number.isFinite(sample.toolMs)) {
    metrics.toolTotalMs += Math.max(0, sample.toolMs);
    metrics.toolSamples += 1;
  }
  if (sample.streamed) {
    metrics.streamingRequests += 1;
  }
}

export function getGrokMetricsSnapshot(): GrokMetricsSnapshot {
  const config = resolveGrokConfig();
  const { metrics } = getGrokState();
  return {
    configured: config.apiKey.length > 0,
    defaultModel: config.defaultModel,
    totalRequests: metrics.totalRequests,
    successfulRequests: metrics.successfulRequests,
    failedRequests: metrics.failedRequests,
    rateLimitFailures: metrics.rateLimitFailures,
    avgLatencyMs:
      metrics.latencySamples > 0
        ? Math.round(metrics.latencyTotalMs / metrics.latencySamples)
        : 0,
    avgTtftMs:
      metrics.ttftSamples > 0
        ? Math.round(metrics.ttftTotalMs / metrics.ttftSamples)
        : 0,
    avgToolMs:
      metrics.toolSamples > 0
        ? Math.round(metrics.toolTotalMs / metrics.toolSamples)
        : 0,
    streamingRequests: metrics.streamingRequests,
  };
}
