import assert from "node:assert/strict";
import test from "node:test";
import type { GoogleGenAI } from "@google/genai";
import {
  GERMINI_KEY_SLOTS,
  GerminiKeyManager,
  GerminiPoolError,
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

test("GERMINI pool preserves exact 7 env var slot names", () => {
  assert.deepEqual(
    GERMINI_KEY_SLOTS.map((s) => s.envName),
    [
      "GERMINI_API_KEY",
      "GERMINI_API_KEY2",
      "GERMINI_API_KEY3",
      "GERMINI_API_KEY4",
      "GERMINI_API_KEY5",
      "GERMINI_API_KEY6",
      "GERMINI_API_KEY7",
    ],
  );
});

test("1. Normal successful AI response uses KEY 1 without failover", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
  });

  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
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
    timeoutMs: 500,
    operation: async () => {
      await new Promise((r) => setTimeout(r, 60));
      return "slow-ok";
    },
  });

  assert.equal(value, "slow-ok");
  assert.equal(meta.keyId, "KEY 1");
});

test("3. API timeout aborts the hung attempt signal and fails over cleanly", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
  });
  let slot1Aborted = false;

  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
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

test("4 & 5. First GERMINI key unavailable fails over to next healthy key", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
    GERMINI_API_KEY3: "test-slot-3",
  });
  const events: Array<{ keyId: string; outcome: string }> = [];

  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
    timeoutMs: 1_000,
    onAttemptEvent: (evt) => events.push({ keyId: evt.keyId, outcome: evt.outcome }),
    operation: async (client) => {
      if (getMockKey(client) === "test-slot-1") {
        throw Object.assign(new Error("fetch failed"), { status: 503 });
      }
      return `served-by-${getMockKey(client)}`;
    },
  });

  assert.equal(value, "served-by-test-slot-2");
  assert.equal(meta.keyId, "KEY 2");
  assert.equal(meta.attempt, 2);
  assert.equal(meta.switched, true);
  assert.ok(events.some((e) => e.keyId === "KEY 1" && e.outcome === "failover"));
  assert.ok(events.some((e) => e.keyId === "KEY 2" && e.outcome === "success"));
});

test("6. All configured keys unavailable stops after trying each key once", async () => {
  const manager = makeManager({
    GERMINI_API_KEY: "test-slot-1",
    GERMINI_API_KEY2: "test-slot-2",
    GERMINI_API_KEY3: "test-slot-3",
  });
  const triedKeys: string[] = [];

  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        timeoutMs: 1_000,
        operation: async (client) => {
          triedKeys.push(getMockKey(client));
          throw Object.assign(new Error("RESOURCE_EXHAUSTED rate limit"), {
            status: 429,
          });
        },
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError &&
      err.category === "rate_limit" &&
      err.httpStatus === 429 &&
      err.attempts === 3,
  );

  assert.deepEqual(triedKeys, ["test-slot-1", "test-slot-2", "test-slot-3"]);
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

test("Background initialization is idempotent, pre-warms preferred client, and skips duplicate keys", async () => {
  let clientCreates = 0;
  let storeLoads = 0;
  let nowMs = 100_000;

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
    now: () => nowMs,
    sharedStore: {
      enabled: true,
      loadAll: async () => {
        storeLoads += 1;
        return [];
      },
      saveAll: async () => true,
    },
  });

  // Calling initializeInBackground multiple times should only hydrate once
  await Promise.all([
    manager.initializeInBackground({ startMaintenance: false }),
    manager.initializeInBackground({ startMaintenance: false }),
  ]);
  await new Promise((r) => setTimeout(r, 10));

  const snapshot = manager.getHealthSnapshot();
  assert.equal(snapshot.configuredKeyCount, 2);
  assert.equal(snapshot.initialized, true);
  assert.equal(snapshot.preferredKeyId, "KEY 1");
  assert.equal(snapshot.nextBackupKeyId, "KEY 3");
  assert.equal(snapshot.sharedStorageStatus, "ready");
  assert.equal(storeLoads, 1);
  assert.equal(clientCreates >= 1, true);
  assert.equal(snapshot.prewarmedClientCount >= 1, true);

  // Zero secret values in snapshot
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("unique-1"), false);
  assert.equal(serialized.includes("unique-3"), false);

  nowMs += 5_000;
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

  assert.equal(snapshot.preferredKeyId, "KEY 2");
  assert.equal(snapshot.nextBackupKeyId, "KEY 3");
  assert.equal(snapshot.cooldownKeyCount, 1);

  manager.dispose();
});

test("O(1) fast selection avoids busy preferred key and refreshes expired cooldowns cleanly", async () => {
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

  // First call hits KEY 1 and fails with 429 cooldown
  const { meta } = await manager.runWithFailover({
    feature: "business_chat",
    operation: async (client) => {
      if (getMockKey(client) === "k1") {
        throw Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 });
      }
      return "ok";
    },
  });

  assert.equal(meta.keyId, "KEY 2");
  assert.equal(manager.selectNextSlotFast(0, nowMs), 1); // KEY 2 is now preferred
  assert.equal(manager.selectNextSlotFast(1 << 1, nowMs), 2); // Skips KEY 1 (cooldown) & KEY 2 (tried) -> KEY 3

  // Advance past KEY 1's 60s cooldown -> selection recomputes lazily
  nowMs += 65_000;
  assert.equal(manager.selectNextSlotFast((1 << 1) | (1 << 2), nowMs), 0); // KEY 1 recovering now eligible again

  const snapshot = manager.getHealthSnapshot();
  assert.ok(snapshot.keySelectionSamples >= 2);
  manager.dispose();
});

test("Shared storage failures fail open without breaking AI requests", async () => {
  const manager = new GerminiKeyManager({
    readEnv: (name) => (name === "GERMINI_API_KEY" ? "k1" : undefined),
    createClient: (apiKey) => ({ __key: apiKey }) as unknown as GoogleGenAI,
    sharedStore: {
      enabled: true,
      loadAll: async () => {
        throw new Error("DB unreachable");
      },
      saveAll: async () => {
        throw new Error("DB unreachable");
      },
    },
  });

  await manager.initializeInBackground({ startMaintenance: false });
  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
    operation: async () => "still-works",
  });

  assert.equal(value, "still-works");
  assert.equal(meta.keyId, "KEY 1");
  assert.equal(manager.getHealthSnapshot().sharedStorageStatus, "unavailable");
  manager.dispose();
});

test("Hot-path calls do not rescan environment variables on every request", async () => {
  let envReads = 0;
  const manager = new GerminiKeyManager({
    readEnv: (name) => {
      envReads += 1;
      if (name === "GERMINI_API_KEY") return "k1";
      if (name === "GERMINI_API_KEY2") return "k2";
      return undefined;
    },
    createClient: (apiKey) => ({ __key: apiKey }) as unknown as GoogleGenAI,
  });

  const readsAfterBoot = envReads;
  assert.equal(readsAfterBoot, 7); // scanned all 7 slots once at boot

  for (let i = 0; i < 20; i += 1) {
    assert.equal(manager.hasConfiguredKeys(), true);
    await manager.runWithFailover({
      feature: "business_chat",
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
  // quota
  const quotaErr = Object.assign(new Error("Quota exceeded for metric"), { status: 429 });
  assert.equal(classifyGerminiError(quotaErr).category, "quota");

  // rate_limit
  const rateErr = Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 });
  assert.equal(classifyGerminiError(rateErr).category, "rate_limit");

  // auth_key (string code UNAUTHENTICATED + API key expired)
  const unauthErr = Object.assign(new Error("Provider rejected request"), {
    code: "unauthenticated",
  });
  assert.equal(classifyGerminiError(unauthErr).category, "auth_key");
  const expiredErr = new Error("API key expired. Please renew the API key.");
  assert.equal(classifyGerminiError(expiredErr).category, "auth_key");

  // invalid_request (404 model unavailable, no key rotation)
  const modelErr = Object.assign(new Error("models/foo is not found"), {
    name: "NotFoundError",
    status: 404,
  });
  const classifiedModel = classifyGerminiError(modelErr);
  assert.equal(classifiedModel.category, "invalid_request");
  assert.equal(classifiedModel.shouldRotateKey, false);
  assert.equal(classifiedModel.httpStatus, 404);
  assert.match(classifiedModel.userMessage, /model/i);

  // network (APIConnectionError wrapping ConnectionError / ECONNREFUSED)
  const netErr = Object.assign(new Error("Unable to make request"), {
    name: "APIConnectionError",
    cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
  });
  assert.equal(classifyGerminiError(netErr).category, "network");

  // timeout (DEADLINE_EXCEEDED)
  const timeoutErr = Object.assign(new Error("Request deadline"), {
    code: "DEADLINE_EXCEEDED",
  });
  assert.equal(classifyGerminiError(timeoutErr).category, "timeout");

  // stream_error (GerminiStreamError / ContinuationInterruptedError)
  const streamErr = Object.assign(new Error("Stream ended before completion"), {
    name: "GerminiStreamError",
  });
  assert.equal(classifyGerminiError(streamErr).category, "stream_error");
  const contErr = Object.assign(new Error("interrupted"), {
    name: "ContinuationInterruptedError",
  });
  assert.equal(classifyGerminiError(contErr).category, "stream_error");

  // app_error (TypeError must NOT rotate keys)
  const appErr = new TypeError("Cannot read properties of undefined (reading 'text')");
  const classifiedApp = classifyGerminiError(appErr);
  assert.equal(classifiedApp.category, "app_error");
  assert.equal(classifiedApp.shouldRotateKey, false);
});

test("runWithFailover emits safe diagnostic fields onAttemptEvent and does not rotate on app_error", async () => {
  const secret1 = "secret-key-alpha-987654";
  const secret2 = "secret-key-beta-123456";
  const events: Array<{
    keyId: string;
    outcome: string;
    category?: string;
    httpStatus?: number | null;
    errorName?: string;
    errorCode?: string | null;
    diagnosticMessage?: string;
  }> = [];

  const manager = makeManager({
    GERMINI_API_KEY: secret1,
    GERMINI_API_KEY2: secret2,
  });

  // First test: failover emits redacted diagnostic details
  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
    onAttemptEvent: (evt) => events.push(evt),
    operation: async (client) => {
      if (getMockKey(client) === secret1) {
        throw Object.assign(new Error(`Rejected token ${secret1}`), {
          name: "AuthenticationError",
          status: 401,
          code: "unauthenticated",
        });
      }
      return "recovered";
    },
  });

  assert.equal(value, "recovered");
  assert.equal(meta.keyId, "KEY 2");
  const failEvt = events.find((e) => e.keyId === "KEY 1" && e.outcome === "failover");
  assert.ok(failEvt);
  assert.equal(failEvt.category, "auth_key");
  assert.equal(failEvt.httpStatus, 401);
  assert.equal(failEvt.errorName, "AuthenticationError");
  assert.equal(failEvt.errorCode, "unauthenticated");
  assert.equal(failEvt.diagnosticMessage?.includes(secret1), false);
  assert.ok(failEvt.diagnosticMessage?.includes("[REDACTED_KEY]"));

  // Second test: app_error stops after 1 attempt without rotating keys
  let appAttempts = 0;
  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        operation: async () => {
          appAttempts += 1;
          throw new TypeError("local bug reading response chunk");
        },
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError && err.category === "app_error" && err.attempts === 1,
  );
  assert.equal(appAttempts, 1);
  manager.dispose();
});

test("pinnedKeyId uses ONLY KEY 5 (GERMINI_API_KEY5) with zero failover", async () => {
  // 1. Always picks KEY 5 even when KEY 1 is configured and healthy
  const manager = makeManager({
    GERMINI_API_KEY: "key-1-value",
    GERMINI_API_KEY5: "key-5-value",
    GERMINI_API_KEY6: "key-6-value",
  });

  const { value, meta } = await manager.runWithFailover({
    feature: "business_chat",
    pinnedKeyId: "KEY 5",
    operation: async (client, ctx) => {
      assert.equal(ctx.keyId, "KEY 5");
      return getMockKey(client);
    },
  });
  assert.equal(value, "key-5-value");
  assert.equal(meta.keyId, "KEY 5");
  assert.equal(meta.switched, false);

  // 2. Never rotates away from KEY 5 on retryable 429/503 and does not block re-testing with cooldown
  const tried: string[] = [];
  await assert.rejects(
    async () => {
      await manager.runWithFailover({
        feature: "business_chat",
        pinnedKeyId: "KEY 5",
        operation: async (_client, ctx) => {
          tried.push(ctx.keyId);
          throw Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 });
        },
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError &&
      err.category === "rate_limit" &&
      err.attempts === 1,
  );
  assert.deepEqual(tried, ["KEY 5"]);
  assert.equal(manager.getHealthSnapshot().cooldownKeyCount, 0);
  manager.dispose();

  // 3. Errors clearly when KEY 5 is missing even if KEY 1 is set
  const missingKey5Manager = makeManager({
    GERMINI_API_KEY: "key-1-value",
  });
  await assert.rejects(
    async () => {
      await missingKey5Manager.runWithFailover({
        feature: "business_chat",
        pinnedKeyId: "KEY 5",
        operation: async () => "should-not-run",
      });
    },
    (err: unknown) =>
      err instanceof GerminiPoolError &&
      err.category === "not_configured" &&
      err.userMessage.includes("GERMINI_API_KEY5"),
  );
  missingKey5Manager.dispose();
});



