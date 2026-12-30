import { NextResponse } from "next/server";
import { requireBusinessOwner } from "@/lib/ai/auth";
import {
  getAiToolLabel,
  isAiResponseStyle,
  normalizeAiModel,
  type AiExecutedToolMeta,
  type AiPendingAction,
  type AiResponseStyle,
} from "@/lib/ai/config";
import {
  buildSystemInstruction,
  getDefaultGeminiModel,
  getFriendlyGeminiError,
  hasGeminiConfig,
  runWithGerminiFailover,
} from "@/lib/ai/gemini-server";
import {
  createToolRequestCache,
  executeBuzaidTool,
  getBuzaidTools,
} from "@/lib/ai/tools";
import { getServerCustomerMessageMonitoring } from "@/lib/ai/settings-server";
import {
  extractConversationContext,
  isComplexAnalyticalQuestion,
} from "@/lib/ai/schema-map";
import {
  sanitizeConversationHistory,
  sanitizeUserText,
} from "@/lib/ai/validation";

const MAX_TOOL_ROUNDS = 6;

function sseEvent(event: string, data: unknown): Uint8Array {
  const encoder = new TextEncoder();
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function splitForSmoothStreaming(text: string): string[] {
  const chunks: string[] = [];
  const parts = text.split(/(\s+)/);
  let buffer = "";
  for (const part of parts) {
    buffer += part;
    if (buffer.length >= 28 || part.includes("\n")) {
      chunks.push(buffer);
      buffer = "";
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks.length > 0 ? chunks : [text];
}

export async function POST(request: Request) {
  const auth = await requireBusinessOwner();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Please send a valid JSON request." },
      { status: 400 },
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Please send a valid message request." },
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const message = sanitizeUserText(record.message, 2000);
  if (!message) {
    return NextResponse.json(
      { error: "Please enter a question or request for BuzAid ai." },
      { status: 400 },
    );
  }

  const history = sanitizeConversationHistory(record.history);
  const model = record.model
    ? normalizeAiModel(record.model)
    : getDefaultGeminiModel();
  const responseStyle: AiResponseStyle = isAiResponseStyle(record.responseStyle)
    ? record.responseStyle
    : "balanced";

  if (!hasGeminiConfig()) {
    return NextResponse.json(
      {
        error:
          "BuzAid ai is not connected yet because no GERMINI_API_KEY is configured on the server. Add GERMINI_API_KEY (and optional backups GERMINI_API_KEY2–GERMINI_API_KEY7) in your deployment environment variables or Settings > Secrets.",
      },
      { status: 503 },
    );
  }

  // Verify AI Customer Message Monitoring toggle on the server (fails closed to false)
  const serverMonitoring = await getServerCustomerMessageMonitoring(auth.context);
  const customerMessageMonitoring = serverMonitoring.persistedInDatabase
    ? serverMonitoring.customerMessageMonitoring
    : record.customerMessageMonitoring === true;

  const userName =
    auth.context.role.user_name?.trim() ||
    auth.context.user.email?.split("@")[0] ||
    "Owner";
  const conversationContext = extractConversationContext(history);
  const needsDeeperReasoning = isComplexAnalyticalQuestion(message);
  const activeTools = getBuzaidTools({ customerMessageMonitoring });
  const systemInstruction = buildSystemInstruction({
    project: auth.context.project,
    userName,
    responseStyle,
    conversationContext,
    customerMessageMonitoring,
  });

  // Build stateless multi-turn input steps (preserving full context across turns without server retention)
  type InteractionInputStep = Record<string, unknown>;
  const conversationSteps: InteractionInputStep[] = [
    ...history.map((turn) =>
      turn.role === "user"
        ? {
            type: "user_input",
            content: [{ type: "text", text: turn.content }],
          }
        : {
            type: "model_output",
            content: [{ type: "text", text: turn.content }],
          },
    ),
    {
      type: "user_input",
      content: [{ type: "text", text: message }],
    },
  ];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const toolsUsed: AiExecutedToolMeta[] = [];
      const pendingActions: AiPendingAction[] = [];

      const safeEnqueue = (chunk: Uint8Array) => {
        try {
          controller.enqueue(chunk);
        } catch {
          // Client disconnected
        }
      };

      try {
        safeEnqueue(
          sseEvent("status", {
            label: "Thinking through your request…",
          }),
        );

        let finalAnswer = "";
        const requestCache = createToolRequestCache();

        for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
          // Only wrap the stateless model call so tool/DB side effects never run twice during key failover.
          const { value: interaction } = await runWithGerminiFailover({
            feature: "business_chat",
            timeoutMs: 25_000,
            operation: (client) =>
              client.interactions.create({
                model,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                input: conversationSteps as any,
                system_instruction: systemInstruction,
                tools: activeTools,
                generation_config: {
                  thinking_level:
                    model === "gemini-3.5-flash-lite"
                      ? "minimal"
                      : needsDeeperReasoning
                        ? "medium"
                        : "low",
                },
                store: false,
              }),
          });

          const steps = (interaction.steps ?? []) as Array<
            Record<string, unknown>
          >;
          const functionCalls = steps.filter(
            (step) => step.type === "function_call",
          );

          if (functionCalls.length === 0) {
            finalAnswer = interaction.output_text?.trim() ?? "";
            break;
          }

          // Preserve all model steps (including thought signatures & tool calls)
          conversationSteps.push(...steps);

          if (functionCalls.length === 1) {
            const singleLabel = getAiToolLabel(
              typeof functionCalls[0].name === "string"
                ? functionCalls[0].name
                : "",
            );
            safeEnqueue(sseEvent("status", { label: `${singleLabel}…` }));
          } else {
            safeEnqueue(
              sseEvent("status", {
                label: `Checking ${functionCalls.length} business sources…`,
              }),
            );
          }

          const executed = await Promise.all(
            functionCalls.map(async (call) => {
              const callId = typeof call.id === "string" ? call.id : "";
              const callName = typeof call.name === "string" ? call.name : "";
              const label = getAiToolLabel(callName);
              const result = await executeBuzaidTool(
                callName,
                call.arguments,
                auth.context,
                requestCache,
                { customerMessageMonitoring },
              );
              return { callId, callName, label, result };
            }),
          );

          const resultSteps: InteractionInputStep[] = [];
          for (const { callId, callName, label, result } of executed) {
            const toolMeta: AiExecutedToolMeta = {
              name: callName,
              label,
              status: result.status,
            };
            toolsUsed.push(toolMeta);
            safeEnqueue(sseEvent("tool", toolMeta));

            if (result.pendingAction) {
              pendingActions.push(result.pendingAction);
              safeEnqueue(sseEvent("pending_action", result.pendingAction));
            }

            resultSteps.push({
              type: "function_result",
              call_id: callId,
              name: callName,
              result: JSON.stringify(result.output),
            });
          }

          conversationSteps.push(...resultSteps);

          safeEnqueue(
            sseEvent("status", {
              label: "Preparing your answer…",
            }),
          );
        }

        if (!finalAnswer) {
          finalAnswer =
            pendingActions.length > 0
              ? "I have prepared a confirmation card below. Please review the details and click **Confirm & save** to apply this change."
              : "I checked your business data, but I couldn't generate a full answer right now. Please try rephrasing your question.";
        }

        for (const chunk of splitForSmoothStreaming(finalAnswer)) {
          safeEnqueue(sseEvent("delta", { text: chunk }));
        }

        safeEnqueue(
          sseEvent("done", {
            content: finalAnswer,
            toolsUsed,
            pendingActions,
            model,
          }),
        );
      } catch (error) {
        const mapped = getFriendlyGeminiError(error);
        safeEnqueue(
          sseEvent("error", {
            message: mapped.message,
            status: mapped.status,
          }),
        );
      } finally {
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
