import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import {
  DEFAULT_GROK_MODEL,
  GrokProviderError,
  classifyGrokError,
  convertBuzaidToolsToXaiTools,
  extractSafeGrokErrorDetails,
  getGrokMetricsSnapshot,
  hasGrokConfig,
  resolveEffectiveGrokModel,
  sanitizeXaiApiKey,
  streamGrokChatCompletion,
  type BuzaidRawToolDefinition,
} from "./grok-server";

function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => Promise<void> | void,
) {
  const previous: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(overrides)) {
    previous[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).then === "function") {
      return (out as Promise<void>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test("convertBuzaidToolsToXaiTools preserves name, description, and JSON schema", () => {
  const rawTools: BuzaidRawToolDefinition[] = [
    {
      type: "function",
      name: "get_sales_summary",
      description: "Retrieve sales summary from business_ledger",
      parameters: {
        type: "object",
        properties: { period: { type: "string", enum: ["today", "this_month"] } },
        required: ["period"],
      },
    },
  ];
  const converted = convertBuzaidToolsToXaiTools(rawTools);
  assert.deepEqual(converted, [
    {
      type: "function",
      function: {
        name: "get_sales_summary",
        description: "Retrieve sales summary from business_ledger",
        parameters: rawTools[0].parameters,
      },
    },
  ]);
});

test("resolveEffectiveGrokModel respects XAI_MODEL override and normalizes legacy Gemini IDs", () => {
  withEnv({ XAI_MODEL: undefined }, () => {
    assert.equal(resolveEffectiveGrokModel(undefined), DEFAULT_GROK_MODEL);
    assert.equal(resolveEffectiveGrokModel("gemini-helium"), DEFAULT_GROK_MODEL);
    assert.equal(resolveEffectiveGrokModel("grok-4.7"), "grok-4.7");
  });
  withEnv({ XAI_MODEL: "grok-4.7" }, () => {
    assert.equal(resolveEffectiveGrokModel(undefined), "grok-4.7");
    assert.equal(resolveEffectiveGrokModel("grok-4.3"), "grok-4.7");
  });
});

test("extractSafeGrokErrorDetails redacts XAI_API_KEY, xai-* tokens, and Bearer headers", () => {
  const secret = "xai-SecretKeyValueForTesting999999";
  const err = Object.assign(
    new Error(`Auth failed with ${secret} and Bearer abc.def.ghi`),
    {
      name: "GrokHttpError",
      status: 401,
      body: JSON.stringify({
        error: {
          code: "invalid_api_key",
          message: `Incorrect API key provided: ${secret}`,
        },
      }),
    },
  );
  const details = extractSafeGrokErrorDetails(err, [secret]);
  assert.equal(details.httpStatus, 401);
  assert.equal(details.errorCode, "invalid_api_key");
  assert.equal(details.redactedMessage.includes(secret), false);
  assert.equal(details.redactedMessage.includes("abc.def.ghi"), false);
  assert.equal(details.combinedUpper.includes(secret.toUpperCase()), false);
  assert.ok(details.redactedMessage.includes("Incorrect API key provided"));
  assert.ok(details.redactedMessage.includes("[REDACTED_KEY]"));

  const bearerErr = new Error(`Header Authorization: Bearer abc.def.ghi rejected for ${secret}`);
  const bearerDetails = extractSafeGrokErrorDetails(bearerErr, [secret]);
  assert.equal(bearerDetails.redactedMessage.includes("abc.def.ghi"), false);
  assert.ok(bearerDetails.redactedMessage.includes("Bearer [REDACTED]"));
});

test("classifyGrokError distinguishes all key error categories accurately", () => {
  assert.equal(classifyGrokError(new Error("XAI_API_KEY not configured")).category, "not_configured");
  assert.equal(classifyGrokError(Object.assign(new Error("bad key"), { status: 401 })).category, "auth_key");
  assert.equal(classifyGrokError(Object.assign(new Error("rate limit exceeded"), { status: 429 })).category, "rate_limit");
  assert.equal(classifyGrokError(Object.assign(new Error("insufficient credits"), { status: 402 })).category, "quota");
  assert.equal(classifyGrokError(Object.assign(new Error("model grok-unknown not found"), { status: 404 })).category, "invalid_request");
  assert.equal(classifyGrokError(Object.assign(new Error("timed out"), { name: "TimeoutError" })).category, "timeout");
  assert.equal(classifyGrokError(Object.assign(new Error("stream ended early"), { name: "GrokStreamError" })).category, "stream_error");
  assert.equal(classifyGrokError(new Error("fetch failed ECONNREFUSED")).category, "network");
  assert.equal(classifyGrokError(new TypeError("cannot read property")).category, "app_error");
});

test("sanitizeXaiApiKey strips accidental quotes, Bearer prefix, assignment, and whitespace", () => {
  const dirty = '  XAI_API_KEY="Bearer xai-TestCleanKey123456"\r\n';
  const res = sanitizeXaiApiKey(dirty);
  assert.equal(res.apiKey, "xai-TestCleanKey123456");
  assert.equal(res.keyShape.strippedAssignment, true);
  assert.equal(res.keyShape.strippedQuotes, true);
  assert.equal(res.keyShape.strippedBearer, true);
  assert.equal(res.keyShape.startsWithXai, true);
  assert.equal(res.keyShape.looksLikeGeminiKey, false);

  const geminiAccidental = sanitizeXaiApiKey("AIzaSyAccidentalGeminiKey123456789");
  assert.equal(geminiAccidental.keyShape.looksLikeGeminiKey, true);
  assert.equal(geminiAccidental.keyShape.startsWithXai, false);
});

test("handles real xAI 400 invalid key, 401 no-credentials, 403 no-credits, and 403 forbidden responses", () => {
  // Real live xAI response shape for bad API key (HTTP 400!)
  const badKeyErr = Object.assign(new Error("xAI API returned HTTP 400"), {
    name: "GrokHttpError",
    status: 400,
    body: JSON.stringify({
      code: "invalid-argument",
      error: "Incorrect API key provided. You can obtain an API key from https://console.x.ai.",
    }),
  });
  const badDetails = extractSafeGrokErrorDetails(badKeyErr);
  assert.equal(badDetails.httpStatus, 400);
  assert.equal(badDetails.errorCode, "invalid-argument");
  assert.ok(badDetails.redactedMessage.includes("Incorrect API key provided"));
  const badClass = classifyGrokError(badKeyErr);
  assert.equal(badClass.category, "auth_key");
  assert.equal(badClass.httpStatus, 400);
  assert.ok(badClass.userMessage.includes("HTTP 400"));

  // Real live xAI response shape for missing auth header (HTTP 401)
  const noCredErr = Object.assign(new Error("xAI API returned HTTP 401"), {
    name: "GrokHttpError",
    status: 401,
    body: JSON.stringify({
      code: "unauthenticated:no-credentials",
      error: "No credentials presented.",
    }),
  });
  const noCredClass = classifyGrokError(noCredErr);
  assert.equal(noCredClass.category, "auth_key");
  assert.equal(noCredClass.httpStatus, 401);
  assert.ok(noCredClass.userMessage.includes("HTTP 401"));

  // Real xAI 403 for newly created team with no credits
  const noCreditsErr = Object.assign(new Error("xAI API returned HTTP 403"), {
    name: "GrokHttpError",
    status: 403,
    body: JSON.stringify({
      code: "permission-denied",
      error: "Your newly created team doesn't have any credits or licenses yet.",
    }),
  });
  const noCreditsClass = classifyGrokError(noCreditsErr);
  assert.equal(noCreditsClass.category, "quota");
  assert.equal(noCreditsClass.httpStatus, 403);
  assert.ok(noCreditsClass.userMessage.includes("credits"));

  // Real xAI 403 for team/model permission denial
  const forbiddenErr = Object.assign(new Error("xAI API returned HTTP 403"), {
    name: "GrokHttpError",
    status: 403,
    body: JSON.stringify({
      code: "permission-denied",
      error: "Permission denied for requested resource.",
    }),
  });
  const forbiddenClass = classifyGrokError(forbiddenErr);
  assert.equal(forbiddenClass.category, "auth_key");
  assert.equal(forbiddenClass.httpStatus, 403);
  assert.ok(forbiddenClass.userMessage.includes("HTTP 403"));
  assert.ok(forbiddenClass.userMessage.includes("permissions"));
});

test("streamGrokChatCompletion handles streaming Hello, fragmented tool calls, 401, 429, empty stream, and missing key", async () => {
  let mode: "hello" | "tool_call" | "http_401" | "http_429" | "empty" | "mid_error" = "hello";
  let lastAuthHeader = "";
  let lastRequestBody: Record<string, unknown> = {};

  const server = http.createServer((req, res) => {
    lastAuthHeader = String(req.headers.authorization ?? "");
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try {
        lastRequestBody = JSON.parse(body) as Record<string, unknown>;
      } catch {
        lastRequestBody = {};
      }
      if (mode === "hello") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hello! " } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "How can I help your business?" }, finish_reason: "stop" }] })}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      } else if (mode === "tool_call") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: "call_sales_1",
                      type: "function",
                      function: { name: "get_sales_", arguments: '{"per' },
                    },
                  ],
                },
              },
            ],
          })}\n\n`,
        );
        res.write(
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      function: { name: "summary", arguments: 'iod":"this_month"}' },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          })}\n\n`,
        );
        res.write("data: [DONE]\n\n");
        res.end();
      } else if (mode === "http_401") {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: { code: "invalid_api_key", message: "Invalid XAI key xai-MockTestSecret123456" },
          }),
        );
      } else if (mode === "http_429") {
        res.writeHead(429, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            error: { code: "rate_limit_exceeded", message: "Too many requests" },
          }),
        );
      } else if (mode === "empty") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end();
      } else if (mode === "mid_error") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(
          `data: ${JSON.stringify({ error: { code: "server_error", message: "Provider overloaded" } })}\n\n`,
        );
        res.end();
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Missing key
    await withEnv({ XAI_API_KEY: undefined, XAI_BASE_URL: baseUrl }, async () => {
      assert.equal(hasGrokConfig(), false);
      await assert.rejects(
        () =>
          streamGrokChatCompletion({
            model: "grok-4.3",
            messages: [{ role: "user", content: "Hello" }],
            onTextDelta: () => {},
          }),
        (err: unknown) =>
          err instanceof GrokProviderError && err.category === "not_configured",
      );
    });

    await withEnv(
      {
        XAI_API_KEY: "xai-MockTestSecret123456",
        XAI_BASE_URL: baseUrl,
      },
      async () => {
        assert.equal(hasGrokConfig(), true);

        // 1. Hello streaming
        mode = "hello";
        const chunks: string[] = [];
        const helloRes = await streamGrokChatCompletion({
          model: "grok-4.3",
          messages: [
            { role: "system", content: "You are BuzAid ai" },
            { role: "user", content: "Hello" },
          ],
          onTextDelta: (d) => chunks.push(d),
        });
        assert.equal(lastAuthHeader, "Bearer xai-MockTestSecret123456");
        assert.equal(lastRequestBody.stream, true);
        assert.equal(helloRes.content, "Hello! How can I help your business?");
        assert.deepEqual(chunks, ["Hello! ", "How can I help your business?"]);
        assert.equal(helloRes.toolCalls.length, 0);

        // 2. Fragmented streaming tool call
        mode = "tool_call";
        const toolRes = await streamGrokChatCompletion({
          model: "grok-4.3",
          messages: [{ role: "user", content: "Show my sales this month" }],
          tools: convertBuzaidToolsToXaiTools([
            {
              type: "function",
              name: "get_sales_summary",
              description: "Sales",
              parameters: { type: "object", properties: {} },
            },
          ]),
          onTextDelta: () => {},
        });
        assert.equal(toolRes.toolCalls.length, 1);
        assert.equal(toolRes.toolCalls[0].id, "call_sales_1");
        assert.equal(toolRes.toolCalls[0].function.name, "get_sales_summary");
        assert.deepEqual(JSON.parse(toolRes.toolCalls[0].function.arguments), {
          period: "this_month",
        });

        // 3. Invalid API key (401) — never leaks raw secret
        mode = "http_401";
        await assert.rejects(
          () =>
            streamGrokChatCompletion({
              model: "grok-4.3",
              messages: [{ role: "user", content: "Hello" }],
              onTextDelta: () => {},
            }),
          (err: unknown) =>
            err instanceof GrokProviderError &&
            err.category === "auth_key" &&
            err.retryable === false &&
            !err.details.redactedMessage.includes("xai-MockTestSecret123456"),
        );

        // 4. Rate limit (429)
        mode = "http_429";
        await assert.rejects(
          () =>
            streamGrokChatCompletion({
              model: "grok-4.3",
              messages: [{ role: "user", content: "Hello" }],
              onTextDelta: () => {},
            }),
          (err: unknown) =>
            err instanceof GrokProviderError &&
            err.category === "rate_limit" &&
            err.retryable === true,
        );

        // 5. Empty premature stream
        mode = "empty";
        await assert.rejects(
          () =>
            streamGrokChatCompletion({
              model: "grok-4.3",
              messages: [{ role: "user", content: "Hello" }],
              onTextDelta: () => {},
            }),
          (err: unknown) =>
            err instanceof GrokProviderError && err.category === "stream_error",
        );

        // 6. Mid-stream API error event
        mode = "mid_error";
        await assert.rejects(
          () =>
            streamGrokChatCompletion({
              model: "grok-4.3",
              messages: [{ role: "user", content: "Hello" }],
              onTextDelta: () => {},
            }),
          (err: unknown) =>
            err instanceof GrokProviderError && err.category === "provider_transient",
        );

        const metrics = getGrokMetricsSnapshot();
        assert.equal(metrics.configured, true);
        assert.ok(metrics.totalRequests >= 6);
        assert.ok(metrics.rateLimitFailures >= 1);
      },
    );
  } finally {
    server.close();
  }
});
