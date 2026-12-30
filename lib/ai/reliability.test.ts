import assert from "node:assert/strict";
import test from "node:test";
import type { GoogleGenAI } from "@google/genai";
import {
  GERMINI_KEY_SLOTS,
  GerminiKeyManager,
  GerminiPoolError,
  classifyGerminiError,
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

