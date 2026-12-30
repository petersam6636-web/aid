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
