import assert from "node:assert/strict";
import test from "node:test";
import type { GoogleGenAI } from "@google/genai";
import {
  CHAT_GERMINI_KEY_IDS,
  GERMINI_KEY_SLOTS,
  GerminiKeyManager,
  GerminiPoolError,
  SEARCH_GERMINI_KEY_IDS,
  classifyGerminiError,
  extractSafeProviderErrorDetails,
} from "./germini-manager";

function makeManager(
  configuredSlots: Partial<Record<(typeof GERMINI_KEY_SLOTS)[number]["envName"], string>>,
  nowFn = () => Date.now(),
) {
  return new GerminiKeyManager({
    readEnv: (name) => configuredSlots[name],
    createClient: (apiKey) => ({ __key: apiKey }) as unknown as GoogleGenAI,
    now: nowFn,
  });
}

function getMockKey(client: GoogleGenAI): string {
  return (client as unknown as { __key: string }).__key;
}

test("GERMINI pool contains strictly 3 env var slots and exact ChatPage / AI Search allocation", () => {
  assert.deepEqual(
    GERMINI_KEY_SLOTS.map((s) => s.envName),
    ["GERMINI_API_KEY", "GERMINI_API_KEY2", "GERMINI_API_KEY3"],
  );
  assert.deepEqual(CHAT_GERMINI_KEY_IDS, ["KEY 1"]);
  assert.deepEqual(SEARCH_GERMINI_KEY_IDS, ["KEY 3"]);
});

test("1. Normal successful ChatPage response uses KEY 1 without failover", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
    GERMINI_API_KEY3: "test-slot-3",
  });

  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
    allowedKeyIds: CHAT_GERMINI_KEY_IDS,
    timeoutMs: 2_000,
    operation: async (client, ctx) => {
      assert.equal(ctx.signal.aborted, false);
      return `ok:${getMockKey(client)}`;
    },
  });

  assert.equal(value, "ok:test-slot-1");
  assert.equal(meta.keyId, "KEY 1");
  assert.equal(meta.attempt, 1);
  assert.equal(meta.switched, false);
});

test("2. Slow AI response completes when within timeout budget", async () => {
  const manager = makeManager({ GERMINI_API_KEY: "test-slot-1" });

  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
    allowedKeyIds: CHAT_GERMINI_KEY_IDS,
    timeoutMs: 500,
    operation: async () => {
      await new Promise((r) => setTimeout(r, 60));
      return "slow-ok";
    },
  });

  assert.equal(value, "slow-ok");
  assert.equal(meta.keyId, "KEY 1");
});

test("3. API timeout aborts the hung attempt signal and fails over cleanly from KEY 1 to KEY 2", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
    GERMINI_API_KEY3: "test-slot-3",
  });
  let slot1Aborted = false;

  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
    allowedKeyIds: ["KEY 1", "KEY 2"],
    timeoutMs: 60,
    operation: async (client, { signal }) => {
      if (getMockKey(client) === "test-slot-1") {
        await new Promise((resolve) => {
          signal.addEventListener("abort", () => {
            slot1Aborted = true;
            resolve(undefined);
          });
        });
        return "zombie-should-not-win";
      }
      return "recovered-on-key-2";
    },
  });

  assert.equal(slot1Aborted, true);
  assert.equal(value, "recovered-on-key-2");
  assert.equal(meta.keyId, "KEY 2");
  assert.equal(meta.switched, true);
});

test("Strict key isolation: ChatPage uses ONLY KEY 1 and KEY 2 (never KEY 3), and AI Search uses ONLY KEY 3", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "chat-key-1",
    GERMINI_API_KEY2: "chat-key-2",
    GERMINI_API_KEY3: "search-key-3",
  });

  // 1. ChatPage (strictly KEY 1 only) failing on KEY 1 must NEVER touch KEY 2 or KEY 3
  const chatTried: string[] = [];
  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        allowedKeyIds: CHAT_GERMINI_KEY_IDS,
        maxAttempts: 1,
        operation: async (client, ctx) => {
          chatTried.push(`${ctx.keyId}:${getMockKey(client)}`);
          throw Object.assign(new Error("RESOURCE_EXHAUSTED quota exceeded"), {
            status: 429,
          });
        },
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError &&
      err.category === "quota" &&
      err.attempts === 1 &&
      err.sharedQuotaSuspected === false &&
      err.userMessage ===
        "The AI assistant has temporarily reached its usage limit. Please try again later.",
  );
  assert.deepEqual(chatTried, ["KEY 1:chat-key-1"]);

  // 2. AI Search must STILL succeed using KEY 3 even though KEY 1 is in cooldown!
  const { value: searchVal, meta: searchMeta } = await manager.runWithFailover({
    feature: "ai_search",
    allowedKeyIds: SEARCH_GERMINI_KEY_IDS,
    maxAttempts: 1,
    operation: async (client, ctx) => {
      assert.equal(ctx.keyId, "KEY 3");
      return `search:${getMockKey(client)}`;
    },
  });
  assert.equal(searchVal, "search:search-key-3");
  assert.equal(searchMeta.keyId, "KEY 3");
  assert.equal(searchMeta.switched, false);

  // 3. When ONLY KEY 2 & KEY 3 are configured, ChatPage reports not_configured and never borrows them
  const nonKey1Manager = makeManager({
    GERMINI_API_KEY2: "backup-key-2",
    GERMINI_API_KEY3: "search-only-key",
  });
  assert.equal(nonKey1Manager.hasConfiguredKeysFor(CHAT_GERMINI_KEY_IDS), false);
  assert.equal(nonKey1Manager.hasConfiguredKeysFor(SEARCH_GERMINI_KEY_IDS), true);
  await assert.rejects(
    async () => {
      await nonKey1Manager.runWithFailover({
        feature: "business_chat",
        allowedKeyIds: CHAT_GERMINI_KEY_IDS,
        maxAttempts: 1,
        operation: async () => "must-not-run",
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError &&
      err.category === "not_configured" &&
      err.userMessage.includes("GERMINI_API_KEY"),
  );

  // 4. When ONLY KEY 1 & KEY 2 are configured, AI Search reports not_configured and never borrows them
  const chatOnlyManager = makeManager({
    GERMINI_API_KEY: "chat-only-1",
    GERMINI_API_KEY2: "chat-only-2",
  });
  assert.equal(chatOnlyManager.hasConfiguredKeysFor(SEARCH_GERMINI_KEY_IDS), false);
  await assert.rejects(
    async () => {
      await chatOnlyManager.runWithFailover({
        feature: "ai_search",
        allowedKeyIds: SEARCH_GERMINI_KEY_IDS,
        maxAttempts: 1,
        operation: async () => "must-not-run",
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError &&
      err.category === "not_configured" &&
      err.userMessage.includes("GERMINI_API_KEY3"),
  );

  manager.dispose();
  nonKey1Manager.dispose();
  chatOnlyManager.dispose();
});

test("Shared-project quota detection flags when both ChatPage keys fail with 429/quota back-to-back", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "k1",
    GERMINI_API_KEY2: "k2",
  });
  const events: Array<{ keyId: string; sharedQuotaSuspected?: boolean }> = [];

  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        allowedKeyIds: ["KEY 1", "KEY 2"],
        onAttemptEvent: (evt) =>
          events.push({ keyId: evt.keyId, sharedQuotaSuspected: evt.sharedQuotaSuspected }),
        operation: async () => {
          throw Object.assign(new Error("RESOURCE_EXHAUSTED rate limit"), {
            status: 429,
          });
        },
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError &&
      err.sharedQuotaSuspected === true &&
      err.attempts === 2 &&
      err.userMessage.includes("same project"),
  );

  assert.equal(events.some((e) => e.keyId === "KEY 2" && e.sharedQuotaSuspected === true), true);
  assert.ok(manager.getHealthSnapshot().lastSharedQuotaSuspectedAt !== null);
  manager.dispose();
});

test("Non-retryable invalid request does NOT rotate keys", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
  });
  let attempts = 0;

  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        allowedKeyIds: CHAT_GERMINI_KEY_IDS,
        operation: async () => {
          attempts += 1;
          throw Object.assign(new Error("INVALID_ARGUMENT: bad schema"), {
            status: 400,
          });
        },
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError &&
      err.category === "invalid_request" &&
      err.httpStatus === 400,
  );

  assert.equal(attempts, 1);
  assert.equal(classifyGerminiError(new Error("GERMINI_API_KEY not configured")).shouldRotateKey, false);
});

test("Post-first-token error never rotates keys to avoid duplicate output", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
  });
  let attempts = 0;

  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        allowedKeyIds: CHAT_GERMINI_KEY_IDS,
        canFailover: () => false,
        operation: async () => {
          attempts += 1;
          throw Object.assign(new Error("stream broke"), {
            status: 503,
            __afterFirstToken: true,
          });
        },
      });
    },
    (err: unknown) => err instanceof GerminiPoolError,
  );

  assert.equal(attempts, 1);
});

test("External caller abort cancels immediately without penalizing keys or rotating", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
  });
  const controller = new AbortController();
  let attempts = 0;

  const promise = manager.runWithFailover({
    feature: "business_chat",
    allowedKeyIds: CHAT_GERMINI_KEY_IDS,
    timeoutMs: 5_000,
    signal: controller.signal,
    operation: async (_client, { signal }) => {
      attempts += 1;
      await new Promise((resolve) => {
        signal.addEventListener("abort", () => resolve(undefined));
      });
      return "should-not-return";
    },
  });

  setTimeout(() => controller.abort(), 30);

  await assert.rejects(promise, (err: unknown) => err instanceof GerminiPoolError);
  assert.equal(attempts, 1);
  const snapshot = manager.getHealthSnapshot();
  assert.equal(snapshot.cooldownKeyCount, 0);
});

test("Deadline budget prevents retrying past the overall request deadline", async () => {
  let fakeNow = 10_000;
  const manager = makeManager(
    {
      GERMINI_API_KEY: "test-slot-1",
      GERMINI_API_KEY2: "test-slot-2",
    },
    () => fakeNow,
  );
  let attempts = 0;

  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        allowedKeyIds: CHAT_GERMINI_KEY_IDS,
        timeoutMs: 5_000,
        deadlineAtMs: fakeNow + 3_000,
        operation: async () => {
          attempts += 1;
          fakeNow += 2_500;
          throw Object.assign(new Error("Service unavailable"), { status: 503 });
        },
      });
    },
    (err: unknown) => err instanceof GerminiPoolError,
  );

  assert.equal(attempts, 1);
});

test("Background initialization is idempotent, pre-warms preferred client, keeps KEY 3 out of ChatPage pointers, and skips duplicate keys", async () => {
  let clientCreates = 0;
  let storeLoads = 0;

  const manager = new GerminiKeyManager({
    readEnv: (name) => {
      if (name === "GERMINI_API_KEY") return "unique-1";
      if (name === "GERMINI_API_KEY2") return "unique-1"; // duplicate -> skipped
      if (name === "GERMINI_API_KEY3") return "unique-3";
      return undefined;
    },
    createClient: (apiKey) => {
      clientCreates += 1;
      return { __key: apiKey } as unknown as GoogleGenAI;
    },
    sharedStore: {
      enabled: true,
      loadAll: async () => {
        storeLoads += 1;
        return [];
      },
      saveAll: async () => true,
    },
  });

  await Promise.all([
    manager.initializeInBackground({ startMaintenance: false }),
    manager.initializeInBackground({ startMaintenance: false }),
  ]);
  await new Promise((r) => setTimeout(r, 10));

  const snapshot = manager.getHealthSnapshot();
  assert.equal(snapshot.configuredKeyCount, 2);
  assert.equal(snapshot.initialized, true);
  assert.equal(snapshot.preferredKeyId, "KEY 1");
  assert.equal(snapshot.nextBackupKeyId, null); // KEY 3 is isolated for AI Search, NOT a ChatPage backup
  assert.equal(snapshot.sharedStorageStatus, "ready");
  assert.equal(storeLoads, 1);
  assert.equal(clientCreates >= 1, true);
  assert.equal(snapshot.prewarmedClientCount >= 1, true);

  // Zero secret values in snapshot
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("unique-1"), false);
  assert.equal(serialized.includes("unique-3"), false);

  manager.dispose();
});

test("Shared status hydration applies active remote cooldowns and ignores expired metadata", async () => {
  const nowMs = 1_000_000;
  const manager = new GerminiKeyManager({
    readEnv: (name) => {
      if (name === "GERMINI_API_KEY") return "k1";
      if (name === "GERMINI_API_KEY2") return "k2";
      if (name === "GERMINI_API_KEY3") return "k3";
      return undefined;
    },
    createClient: (apiKey) => ({ __key: apiKey }) as unknown as GoogleGenAI,
    now: () => nowMs,
    sharedStore: {
      enabled: true,
      loadAll: async () => [
        {
          id: "KEY 1",
          status: "cooldown",
          cooldownUntil: nowMs + 60_000,
          lastSuccessAt: null,
          lastFailureAt: nowMs - 2_000,
          lastFailureCategory: "rate_limit",
          successCount: 1,
          failureCount: 1,
          rateLimitCount: 1,
          quotaCount: 0,
          avgLatencyMs: 250,
          updatedAt: nowMs - 1_000,
        },
        {
          // Stale metadata older than 10 min TTL -> must be ignored
          id: "KEY 2",
          status: "cooldown",
          cooldownUntil: nowMs + 60_000,
          lastSuccessAt: null,
          lastFailureAt: nowMs - 15 * 60_000,
          lastFailureCategory: "rate_limit",
          successCount: 0,
          failureCount: 3,
          rateLimitCount: 3,
          quotaCount: 0,
          avgLatencyMs: 0,
          updatedAt: nowMs - 15 * 60_000,
        },
      ],
      saveAll: async () => true,
    },
  });

  await manager.initializeInBackground({ startMaintenance: false });
  const snapshot = manager.getHealthSnapshot();

  // ChatPage strictly tracks KEY 1 only, so when KEY 1 is in cooldown preferredKeyId is null
  assert.equal(snapshot.preferredKeyId, null);
  assert.equal(snapshot.nextBackupKeyId, null);
  assert.equal(snapshot.cooldownKeyCount, 1);
  // Stale metadata for KEY 2 was still ignored (eligible when explicitly allowed)
  assert.equal(manager.selectNextSlotFast(0, nowMs, (1 << 0) | (1 << 1)), 1);

  manager.dispose();
});

test("O(1) fast selection promotes KEY 2 on KEY 1 cooldown and recovers KEY 1 after cooldown expires", async () => {
  let nowMs = 500_000;
  const manager = new GerminiKeyManager({
    readEnv: (name) => {
      if (name === "GERMINI_API_KEY") return "k1";
      if (name === "GERMINI_API_KEY2") return "k2";
      if (name === "GERMINI_API_KEY3") return "k3";
      return undefined;
    },
    createClient: (apiKey) => ({ __key: apiKey }) as unknown as GoogleGenAI,
    now: () => nowMs,
  });

  const { meta } = await manager.runWithFailover({
    feature: "business_chat",
    allowedKeyIds: ["KEY 1", "KEY 2"],
    operation: async (client) => {
      if (getMockKey(client) === "k1") {
        throw Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 });
      }
      return "ok";
    },
  });

  const chatMask = (1 << 0) | (1 << 1);
  assert.equal(meta.keyId, "KEY 2");
  assert.equal(manager.selectNextSlotFast(0, nowMs, chatMask), 1); // KEY 2 preferred
  assert.equal(manager.selectNextSlotFast(1 << 1, nowMs, chatMask), -1); // KEY 1 in cooldown, KEY 3 excluded

  // Advance past KEY 1's 60s cooldown -> selection recomputes lazily
  nowMs += 65_000;
  assert.equal(manager.selectNextSlotFast(1 << 1, nowMs, chatMask), 0); // KEY 1 recovering now eligible again

  const snapshot = manager.getHealthSnapshot();
  assert.ok(snapshot.keySelectionSamples >= 2);
  manager.dispose();
});

test("Hot-path calls do not rescan environment variables on every request", async () => {
  let envReads = 0;
  const manager = new GerminiKeyManager({
    readEnv: (name) => {
      envReads += 1;
      if (name === "GERMINI_API_KEY") return "k1";
      if (name === "GERMINI_API_KEY2") return "k2";
      if (name === "GERMINI_API_KEY3") return "k3";
      return undefined;
    },
    createClient: (apiKey) => ({ __key: apiKey }) as unknown as GoogleGenAI,
  });

  const readsAfterBoot = envReads;
  assert.equal(readsAfterBoot, 3); // scanned strictly 3 slots once at boot

  for (let i = 0; i < 20; i += 1) {
    assert.equal(manager.hasConfiguredKeys(), true);
    await manager.runWithFailover({
      feature: "business_chat",
      allowedKeyIds: CHAT_GERMINI_KEY_IDS,
      operation: async () => "fast",
    });
  }

  assert.equal(envReads, readsAfterBoot); // ZERO env rescans on hot path!
  manager.dispose();
});

test("extractSafeProviderErrorDetails unwraps cause, parses JSON body, preserves string code, and redacts secrets", () => {
  const secretSlot = "super-secret-slot-value-123";
  const fakeGoogleKey = "AIzaSyFakeKeyForTesting1234567890";
  const cause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:443"), {
    name: "Error",
    code: "ECONNREFUSED",
  });
  const err = Object.assign(
    new Error(`Request failed with ${secretSlot} and ${fakeGoogleKey} Bearer abc.def.ghi`),
    {
      name: "BadRequestError",
      code: "unauthenticated",
      body: JSON.stringify({
        error: {
          code: 401,
          status: "UNAUTHENTICATED",
          message: `API key ${fakeGoogleKey} rejected with x-goog-api-key: ${secretSlot}`,
        },
      }),
      cause,
    },
  );

  const details = extractSafeProviderErrorDetails(err, [secretSlot]);
  assert.equal(details.errorName, "BadRequestError");
  assert.equal(details.httpStatus, 401);
  assert.equal(details.errorCode, "unauthenticated");
  assert.equal(details.causeName, "Error");
  assert.equal(details.causeCode, "ECONNREFUSED");
  assert.equal(details.redactedMessage.includes(secretSlot), false);
  assert.equal(details.redactedMessage.includes(fakeGoogleKey), false);
  assert.equal(details.redactedMessage.includes("abc.def.ghi"), false);
  assert.equal(details.combinedUpper.includes(secretSlot.toUpperCase()), false);
  assert.equal(details.combinedUpper.includes(fakeGoogleKey.toUpperCase()), false);
  assert.ok(details.redactedMessage.includes("[REDACTED_KEY]"));
  assert.ok(details.redactedMessage.includes("Bearer [REDACTED]"));
});

test("classifyGerminiError distinguishes quota, rate_limit, auth_key, invalid_request, network, timeout, stream_error, and app_error", () => {
  assert.equal(
    classifyGerminiError(Object.assign(new Error("Quota exceeded"), { status: 429 })).category,
    "quota",
  );
  assert.equal(
    classifyGerminiError(Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 })).category,
    "rate_limit",
  );
  assert.equal(
    classifyGerminiError(Object.assign(new Error("Provider rejected"), { code: "unauthenticated" })).category,
    "auth_key",
  );
  const modelErr = classifyGerminiError(
    Object.assign(new Error("models/foo not found"), { name: "NotFoundError", status: 404 }),
  );
  assert.equal(modelErr.category, "invalid_request");
  assert.equal(modelErr.shouldRotateKey, false);
  assert.equal(modelErr.httpStatus, 404);
  assert.equal(
    classifyGerminiError(
      Object.assign(new Error("Unable to make request"), {
        name: "APIConnectionError",
        cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
      }),
    ).category,
    "network",
  );
  assert.equal(
    classifyGerminiError(Object.assign(new Error("deadline"), { code: "DEADLINE_EXCEEDED" })).category,
    "timeout",
  );
  assert.equal(
    classifyGerminiError(Object.assign(new Error("broken stream"), { name: "GerminiStreamError" })).category,
    "stream_error",
  );
  const appErr = classifyGerminiError(new TypeError("Cannot read properties of undefined"));
  assert.equal(appErr.category, "app_error");
  assert.equal(appErr.shouldRotateKey, false);
});

test("classifyGerminiError computes accurate resetAt and resetSource for Retry-After, rate_limit, and daily quota", () => {
  const fixedNow = Date.UTC(2026, 11, 30, 9, 30, 0); // Dec 30 2026 09:30 UTC (01:30 PT)

  // 1. Retry-After header takes top priority
  const retryErr = Object.assign(new Error("RESOURCE_EXHAUSTED"), {
    status: 429,
    headers: { "retry-after": "120" },
  });
  const retryClassified = classifyGerminiError(retryErr, fixedNow);
  assert.equal(retryClassified.category, "rate_limit");
  assert.equal(retryClassified.resetSource, "retry_after");
  assert.equal(retryClassified.retryAfterSeconds, 120);
  assert.equal(retryClassified.resetAt, new Date(fixedNow + 120_000).toISOString());

  // 2. Daily quota without Retry-After uses next midnight Pacific Time (08:00 UTC in Dec PST)
  const dailyErr = Object.assign(new Error("Daily quota limit exceeded (RPD)"), {
    status: 429,
  });
  const dailyClassified = classifyGerminiError(dailyErr, fixedNow);
  assert.equal(dailyClassified.category, "quota");
  assert.equal(dailyClassified.resetSource, "daily_pacific");
  assert.equal(dailyClassified.resetAt, "2026-12-31T08:00:00.000Z");
  assert.ok((dailyClassified.retryAfterSeconds ?? 0) > 0);

  // 3. Generic rate limit without Retry-After uses 60s cooldown window
  const genericRate = classifyGerminiError(
    Object.assign(new Error("TOO_MANY_REQUESTS"), { status: 429 }),
    fixedNow,
  );
  assert.equal(genericRate.category, "rate_limit");
  assert.equal(genericRate.resetSource, "cooldown");
  assert.equal(genericRate.retryAfterSeconds, 60);
  assert.equal(genericRate.resetAt, new Date(fixedNow + 60_000).toISOString());
});

test("business_chat performs one bounded transient retry on 503/network blip and recovers on same key", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
  });
  let attempts = 0;

  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
    allowedKeyIds: CHAT_GERMINI_KEY_IDS,
    timeoutMs: 8_000,
    deadlineAtMs: Date.now() + 12_000,
    operation: async () => {
      attempts += 1;
      if (attempts === 1) {
        throw Object.assign(new Error("ECONNABORTED transient blip"), {
          code: "ECONNABORTED",
        });
      }
      return "recovered-after-retry";
    },
  });

  assert.equal(attempts, 2);
  assert.equal(value, "recovered-after-retry");
  assert.equal(meta.keyId, "KEY 1");
  manager.dispose();
});

test("business_chat retries at most once on persistent transient failure with a single key", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
  });
  let attempts = 0;

  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        allowedKeyIds: CHAT_GERMINI_KEY_IDS,
        timeoutMs: 8_000,
        deadlineAtMs: Date.now() + 12_000,
        operation: async () => {
          attempts += 1;
          throw Object.assign(new Error("Service unavailable"), { status: 503 });
        },
      });
    },
    (err: unknown) => err instanceof GerminiPoolError,
  );

  assert.equal(attempts, 2);
  manager.dispose();
});

test("classifyGerminiError classifies ECONNABORTED, EPIPE, and unexpected end as network", () => {
  for (const msg of ["ECONNABORTED", "write EPIPE", "broken pipe", "premature close", "unexpected end"]) {
    assert.equal(classifyGerminiError(new Error(msg)).category, "network");
  }
});

test("GerminiPoolError preserves redacted diagnosticDetails without leaking API keys", async () => {
  const secretKey = "super-secret-live-key-999";
  const manager = makeManager({
    GERMINI_API_KEY: secretKey,
  });

  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        allowedKeyIds: CHAT_GERMINI_KEY_IDS,
        operation: async () => {
          throw Object.assign(
            new Error(`INVALID_ARGUMENT: unknown field foo with key ${secretKey}`),
            { name: "BadRequestError", status: 400 },
          );
        },
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof GerminiPoolError);
      assert.ok(err.diagnosticDetails);
      assert.equal(err.diagnosticDetails.httpStatus, 400);
      assert.equal(err.diagnosticDetails.errorName, "BadRequestError");
      assert.ok(err.diagnosticDetails.redactedMessage.includes("unknown field foo"));
      assert.equal(err.diagnosticDetails.redactedMessage.includes(secretKey), false);
      assert.ok(err.diagnosticDetails.redactedMessage.includes("[REDACTED_KEY]"));
      return true;
    },
  );
  manager.dispose();
});

test("extractSafeProviderErrorDetails unwraps nested error objects and classifies 529/capacity/limit errors", () => {
  const nestedRateErr = {
    error: {
      code: 429,
      status: "RESOURCE_EXHAUSTED",
      message: "You exceeded your current limit, please retry later.",
    },
  };
  const details = extractSafeProviderErrorDetails(nestedRateErr);
  assert.equal(details.httpStatus, 429);
  assert.equal(details.errorCode, "RESOURCE_EXHAUSTED");
  assert.equal(classifyGerminiError(nestedRateErr).category, "rate_limit");

  const capacityErr = { error: { code: 529, message: "Server at capacity" } };
  assert.equal(classifyGerminiError(capacityErr).category, "provider_transient");
});


