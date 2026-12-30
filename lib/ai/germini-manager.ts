import "server-only";

import { GoogleGenAI } from "@google/genai";

/**
 * Centralized 7-key GERMINI API management system for BuzAid.
 *
 * CRITICAL: Environment variable prefix is strictly "GERMINI" (G-E-R-M-I-N-I):
 *   GERMINI_API_KEY, GERMINI_API_KEY2, ..., GERMINI_API_KEY7
 *
 * Never exposes, returns, or logs actual API key values.
 * Keeps proactive backup readiness (O(1) next-backup pointer updated after real requests),
 * intelligent error classification, Retry-After cooldowns, safe concurrency, and metrics.
 */

export const GERMINI_KEY_SLOTS = [
  { id: "KEY 1", envName: "GERMINI_API_KEY" },
  { id: "KEY 2", envName: "GERMINI_API_KEY2" },
  { id: "KEY 3", envName: "GERMINI_API_KEY3" },
  { id: "KEY 4", envName: "GERMINI_API_KEY4" },
  { id: "KEY 5", envName: "GERMINI_API_KEY5" },
  { id: "KEY 6", envName: "GERMINI_API_KEY6" },
  { id: "KEY 7", envName: "GERMINI_API_KEY7" },
] as const;

export type GerminiKeyId = (typeof GERMINI_KEY_SLOTS)[number]["id"];
export type GerminiKeyEnvName = (typeof GERMINI_KEY_SLOTS)[number]["envName"];

export type GerminiErrorCategory =
  | "rate_limit"
  | "quota"
  | "auth_key"
  | "provider_transient"
  | "timeout"
  | "invalid_request"
  | "not_configured"
  | "unknown";

export type GerminiKeyStatus = "healthy" | "cooldown" | "recovering" | "missing";

export type GerminiFeature =
  | "business_chat"
  | "message_alert"
  | "ai_search"
  | "other";

export type ClassifiedGerminiError = {
  category: GerminiErrorCategory;
  shouldRotateKey: boolean;
  cooldownMs: number;
  httpStatus: number;
  userMessage: string;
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
  streamingRequests: number;
  featureMetrics: Record<GerminiFeature, GerminiFeatureMetricsSnapshot>;
  preferredKeyId: GerminiKeyId | null;
  nextBackupKeyId: GerminiKeyId | null;
  configuredKeyCount: number;
  eligibleKeyCount: number;
  cooldownKeyCount: number;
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
  streamingRequests: number;
  features: Record<GerminiFeature, FeatureMetricBucket>;
};

export class GerminiPoolError extends Error {
  category: GerminiErrorCategory;
  httpStatus: number;
  userMessage: string;
  attempts: number;

  constructor(classified: ClassifiedGerminiError, attempts: number) {
    super(classified.userMessage);
    this.name = "GerminiPoolError";
    this.category = classified.category;
    this.httpStatus = classified.httpStatus;
    this.userMessage = classified.userMessage;
    this.attempts = attempts;
  }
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

function readErrorStatusCode(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const record = error as Record<string, unknown>;
  const status =
    record.status ??
    record.statusCode ??
    (record.response as Record<string, unknown> | undefined)?.status;
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

export function classifyGerminiError(
  error: unknown,
  nowMs = Date.now(),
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
  const status = readErrorStatusCode(error);
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const upper = rawMessage.toUpperCase();

  // Never rotate keys for client/request/schema/model bugs affecting all keys equally.
  if (
    status === 400 ||
    status === 404 ||
    upper.includes("INVALID_ARGUMENT") ||
    upper.includes("MALFORMED_FUNCTION") ||
    upper.includes("FUNCTION_DECLARATION") ||
    upper.includes("UNSUPPORTED MODEL") ||
    upper.includes("MODEL NOT FOUND") ||
    upper.includes("RESPONSE_SCHEMA") ||
    upper.includes("INVALID JSON RESPONSE") ||
    upper.includes("INVALID RESPONSE STRUCTURE")
  ) {
    return {
      category: "invalid_request",
      shouldRotateKey: false,
      cooldownMs: 0,
      httpStatus: 400,
      userMessage:
        "BuzAid AI could not process this request format right now. Please try rephrasing.",
    };
  }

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
    return {
      category: "quota",
      shouldRotateKey: true,
      cooldownMs: retryAfterMs ?? 5 * 60_000,
      httpStatus: 429,
      userMessage:
        "BuzAid AI reached its usage limit right now. Please try again in a moment.",
    };
  }

  // Rate limiting -> rotate immediately and respect Retry-After
  if (
    status === 429 ||
    upper.includes("RESOURCE_EXHAUSTED") ||
    upper.includes("RATE LIMIT") ||
    upper.includes("TOO MANY REQUESTS")
  ) {
    return {
      category: "rate_limit",
      shouldRotateKey: true,
      cooldownMs: retryAfterMs ?? 60_000,
      httpStatus: 429,
      userMessage:
        "BuzAid AI reached its usage limit right now. Please try again in a moment.",
    };
  }

  // Key-specific authentication failure -> rotate in case backup key is valid
  if (
    status === 401 ||
    status === 403 ||
    upper.includes("API_KEY_INVALID") ||
    upper.includes("API KEY NOT VALID") ||
    upper.includes("PERMISSION_DENIED")
  ) {
    return {
      category: "auth_key",
      shouldRotateKey: true,
      cooldownMs: 10 * 60_000,
      httpStatus: 503,
      userMessage:
        "BuzAid AI could not authenticate with the server keys. Check your GERMINI_API_KEY settings.",
    };
  }

  // Request timeout -> short cooldown, try backup key immediately
  if (
    upper.includes("TIMEOUT") ||
    upper.includes("TIMED OUT") ||
    upper.includes("ABORT") ||
    upper.includes("ETIMEDOUT")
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

  // Temporary provider / server errors -> short cooldown and bounded failover
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    upper.includes("UNAVAILABLE") ||
    upper.includes("OVERLOADED") ||
    upper.includes("INTERNAL") ||
    upper.includes("ECONNRESET") ||
    upper.includes("FETCH FAILED")
  ) {
    return {
      category: "provider_transient",
      shouldRotateKey: true,
      cooldownMs: retryAfterMs ?? 20_000,
      httpStatus: 503,
      userMessage:
        "BuzAid AI is temporarily busy right now. Please try again shortly.",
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

export class GerminiKeyManager {
  private readonly readEnv: (name: GerminiKeyEnvName) => string | undefined;
  private readonly createClientFn: (apiKey: string) => GoogleGenAI;
  private readonly nowFn: () => number;
  private readonly slots: InternalSlotState[];
  private static readonly ENV_SYNC_TTL_MS = 15_000;
  private preferredSlotIndex = -1;
  private nextBackupSlotIndex = -1;
  private lastEnvSyncAt = 0;
  private configuredKeyCountCached = 0;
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
    this.slots = GERMINI_KEY_SLOTS.map((slot) => ({
      id: slot.id,
      envName: slot.envName,
      apiKey: null,
      client: null,
      cooldownUntil: 0,
      consecutiveFailures: 0,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastFailureCategory: null,
      successCount: 0,
      failureCount: 0,
      rateLimitCount: 0,
      quotaCount: 0,
      inFlight: 0,
      latencyTotalMs: 0,
      latencySamples: 0,
    }));
    this.syncKeysFromEnv();
    this.recomputeReadinessPointers();
  }

  /**
   * Synchronizes all 7 GERMINI environment variables without clearing healthy state.
   * Skips missing, blank, or duplicate key values cleanly. Throttled by ENV_SYNC_TTL_MS
   * on the hot path so active chats avoid scanning all env vars on every single call.
   */
  public syncKeysFromEnv(force = false): void {
    const nowMs = this.nowFn();
    if (
      !force &&
      this.configuredKeyCountCached > 0 &&
      this.lastEnvSyncAt > 0 &&
      nowMs - this.lastEnvSyncAt < GerminiKeyManager.ENV_SYNC_TTL_MS
    ) {
      return;
    }

    const seenKeys = new Set<string>();
    let count = 0;
    for (const slot of this.slots) {
      const raw = this.readEnv(slot.envName)?.trim() ?? "";
      if (!raw || seenKeys.has(raw)) {
        slot.apiKey = null;
        slot.client = null;
        continue;
      }
      seenKeys.add(raw);
      count += 1;
      if (slot.apiKey !== raw) {
        slot.apiKey = raw;
        slot.client = null;
        slot.cooldownUntil = 0;
        slot.consecutiveFailures = 0;
        slot.lastFailureCategory = null;
      }
    }
    this.configuredKeyCountCached = count;
    this.lastEnvSyncAt = nowMs;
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
   * Proactively maintains preferredSlotIndex and nextBackupSlotIndex in O(7)
   * after every state transition so failover never searches blindly under load.
   */
  private recomputeReadinessPointers(): void {
    const nowMs = this.nowFn();
    const healthyIndices: number[] = [];
    const recoveringIndices: number[] = [];

    for (let i = 0; i < this.slots.length; i += 1) {
      const status = this.getSlotStatus(this.slots[i], nowMs);
      if (status === "healthy") healthyIndices.push(i);
      else if (status === "recovering") recoveringIndices.push(i);
    }

    const eligible = [...healthyIndices, ...recoveringIndices];
    if (eligible.length === 0) {
      this.preferredSlotIndex = -1;
      this.nextBackupSlotIndex = -1;
      return;
    }

    // Keep current preferred key if it is still healthy (avoid unnecessary random rotation).
    if (
      this.preferredSlotIndex >= 0 &&
      healthyIndices.includes(this.preferredSlotIndex)
    ) {
      // Keep preferred key sticky
    } else if (healthyIndices.length > 0) {
      this.preferredSlotIndex = healthyIndices[0];
    } else {
      // Choose the recovering key whose cooldown expired earliest
      recoveringIndices.sort(
        (a, b) => this.slots[a].cooldownUntil - this.slots[b].cooldownUntil,
      );
      this.preferredSlotIndex = recoveringIndices[0];
    }

    const backups = eligible.filter((idx) => idx !== this.preferredSlotIndex);
    this.nextBackupSlotIndex = backups.length > 0 ? backups[0] : -1;
  }

  public hasConfiguredKeys(): boolean {
    this.syncKeysFromEnv();
    return this.configuredKeyCountCached > 0;
  }

  public getConfiguredKeyCount(): number {
    this.syncKeysFromEnv();
    return this.configuredKeyCountCached;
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
   * Returns ordered eligible slot indices without duplicating tried slots.
   * For concurrent bursts, gently prefers a ready healthy backup if the preferred
   * slot already has >= 2 in-flight requests so customers don't pile onto one key.
   */
  private pickNextEligibleSlot(tried: Set<number>): number {
    const nowMs = this.nowFn();
    this.recomputeReadinessPointers();

    const candidates: number[] = [];
    for (let i = 0; i < this.slots.length; i += 1) {
      if (tried.has(i)) continue;
      const status = this.getSlotStatus(this.slots[i], nowMs);
      if (status === "healthy" || status === "recovering") {
        candidates.push(i);
      }
    }

    if (candidates.length === 0) return -1;

    // Prefer healthy over recovering, then respect preferredSlotIndex, then lower inFlight
    candidates.sort((a, b) => {
      const sa = this.getSlotStatus(this.slots[a], nowMs) === "healthy" ? 0 : 1;
      const sb = this.getSlotStatus(this.slots[b], nowMs) === "healthy" ? 0 : 1;
      if (sa !== sb) return sa - sb;

      const aHeavy = this.slots[a].inFlight >= 2 ? 1 : 0;
      const bHeavy = this.slots[b].inFlight >= 2 ? 1 : 0;
      if (aHeavy !== bHeavy) return aHeavy - bHeavy;

      const aPreferred = a === this.preferredSlotIndex ? 0 : a === this.nextBackupSlotIndex ? 1 : 2;
      const bPreferred = b === this.preferredSlotIndex ? 0 : b === this.nextBackupSlotIndex ? 1 : 2;
      if (aPreferred !== bPreferred) return aPreferred - bPreferred;

      return a - b;
    });

    return candidates[0];
  }

  public getPreferredClient(): GoogleGenAI | null {
    this.syncKeysFromEnv();
    this.recomputeReadinessPointers();
    if (this.preferredSlotIndex >= 0) {
      return this.getOrCreateClient(this.slots[this.preferredSlotIndex]);
    }
    const firstConfigured = this.slots.find((slot) => Boolean(slot.apiKey));
    return firstConfigured ? this.getOrCreateClient(firstConfigured) : null;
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
    signal?: AbortSignal;
    canFailover?: () => boolean;
    onAttemptEvent?: (event: GerminiAttemptEvent) => void;
    operation: (
      client: GoogleGenAI,
      context: { keyId: GerminiKeyId; attempt: number; signal: AbortSignal },
    ) => Promise<T>;
  }): Promise<{ value: T; meta: GerminiFailoverMeta }> {
    this.syncKeysFromEnv();
    this.recomputeReadinessPointers();
    this.metrics.totalRequests += 1;
    const featureBucket = this.metrics.features[options.feature];
    featureBucket.requests += 1;

    const configuredCount = this.configuredKeyCountCached;
    if (configuredCount === 0) {
      this.metrics.failedRequests += 1;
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

    const maxAttempts = Math.min(
      configuredCount,
      Math.max(1, options.maxAttempts ?? configuredCount),
    );
    const tried = new Set<number>();
    let lastClassified: ClassifiedGerminiError | null = null;
    let attemptCount = 0;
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

      const slotIndex = this.pickNextEligibleSlot(tried);
      if (slotIndex === -1) {
        break;
      }

      tried.add(slotIndex);
      const slot = this.slots[slotIndex];
      const attemptNumber = attemptCount + 1;
      if (attemptCount > 0) {
        this.metrics.keySwitches += 1;
      }
      attemptCount = attemptNumber;

      const callStart = this.nowFn();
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

        slot.cooldownUntil = 0;
        slot.consecutiveFailures = 0;
        slot.lastSuccessAt = completedAt;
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

        this.recomputeReadinessPointers();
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

        const classified = classifyGerminiError(error, nowMs);
        lastClassified = classified;

        slot.lastFailureAt = nowMs;
        slot.lastFailureCategory = classified.category;
        slot.failureCount += 1;
        slot.consecutiveFailures += 1;

        if (classified.category === "rate_limit") {
          slot.rateLimitCount += 1;
          this.metrics.quotaAndRateLimitFailures += 1;
        } else if (classified.category === "quota") {
          slot.quotaCount += 1;
          this.metrics.quotaAndRateLimitFailures += 1;
        }

        const afterFirstToken = Boolean(errObj?.__afterFirstToken);
        const allowFailover =
          !afterFirstToken && (options.canFailover ? options.canFailover() : true);
        const hasBudgetLeft =
          typeof options.deadlineAtMs !== "number" ||
          options.deadlineAtMs - nowMs > 2_000;

        if (classified.shouldRotateKey && classified.cooldownMs > 0) {
          slot.cooldownUntil = nowMs + classified.cooldownMs;
          // Immediately promote the pre-selected backup for subsequent concurrent requests
          this.recomputeReadinessPointers();
        }

        if (
          allowFailover &&
          hasBudgetLeft &&
          classified.shouldRotateKey &&
          classified.cooldownMs > 0 &&
          attemptCount < maxAttempts &&
          this.pickNextEligibleSlot(tried) !== -1
        ) {
          options.onAttemptEvent?.({
            keyId: slot.id,
            attempt: attemptNumber,
            outcome: classified.category === "timeout" ? "timeout" : "failover",
            category: classified.category,
            latencyMs,
            cooldownMs: classified.cooldownMs,
          });
          continue;
        }

        options.onAttemptEvent?.({
          keyId: slot.id,
          attempt: attemptNumber,
          outcome: classified.category === "timeout" ? "timeout" : "failure",
          category: classified.category,
          latencyMs,
        });

        // Non-rotatable error, exhausted budget, or streaming already emitted tokens to the client
        this.metrics.failedRequests += 1;
        throw new GerminiPoolError(classified, attemptNumber);
      } finally {
        slot.inFlight = Math.max(0, slot.inFlight - 1);
      }
    }

    this.metrics.failedRequests += 1;
    const finalError: ClassifiedGerminiError =
      lastClassified ?? {
        category: "rate_limit",
        shouldRotateKey: false,
        cooldownMs: 0,
        httpStatus: 429,
        userMessage:
          "All configured BuzAid AI keys are temporarily in cooldown. Please try again shortly.",
      };
    throw new GerminiPoolError(finalError, attemptCount);
  }

  /**
   * Returns safe, admin-only health metrics with ZERO raw API key values or prefixes.
   */
  public getHealthSnapshot(): GerminiHealthSnapshot {
    this.syncKeysFromEnv();
    this.recomputeReadinessPointers();
    const nowMs = this.nowFn();

    let configuredKeyCount = 0;
    let eligibleKeyCount = 0;
    let cooldownKeyCount = 0;

    const keys: GerminiKeyHealthSnapshot[] = this.slots.map((slot, index) => {
      const configured = Boolean(slot.apiKey);
      const status = this.getSlotStatus(slot, nowMs);
      if (configured) configuredKeyCount += 1;
      if (status === "healthy" || status === "recovering") eligibleKeyCount += 1;
      if (status === "cooldown") cooldownKeyCount += 1;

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
      keys,
    };
  }
}

const globalForGermini = globalThis as typeof globalThis & {
  __buzaidGerminiManager?: GerminiKeyManager;
};

export function getGerminiManager(): GerminiKeyManager {
  if (!globalForGermini.__buzaidGerminiManager) {
    globalForGermini.__buzaidGerminiManager = new GerminiKeyManager();
  }
  return globalForGermini.__buzaidGerminiManager;
}
