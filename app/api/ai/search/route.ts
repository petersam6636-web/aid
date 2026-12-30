import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getGeminiClient, hasGeminiConfig } from "@/lib/ai/gemini-server";
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  clampSearchInt,
  isRecord,
  loadCatalogCached,
  loadCategoriesCached,
  readSearchCoordinates,
  searchProjectsFastDb,
} from "@/lib/search/db";
import {
  buildBroaderSuggestions,
  hasStrongDirectMatch,
  parseSearchIntent,
  rankAndFilterProjects,
  type SearchApiResponse,
  type SearchFallbackReason,
  type SearchIntent,
  type SearchProjectCandidate,
} from "@/lib/search/intent";

const MAX_QUERY_LENGTH = 200;
const INTENT_CACHE_TTL_MS = 10 * 60_000;
const INTENT_CACHE_MAX = 300;
const AI_TIMEOUT_MS = 4_500;
const DEFAULT_SEARCH_MODEL = "gemini-3.5-flash-lite";

const FALLBACK_NOTICE =
  "AI search is temporarily unavailable. We've switched to regular search so you can continue finding services.";

type CachedAiExtraction = {
  loadedAt: number;
  keywords: string[];
  categories: string[];
  wantsNearby: boolean;
  wantsFastQueue: boolean;
  summary: string;
};

type CircuitState = {
  consecutiveFailures: number;
  cooldownUntil: number;
  reason: SearchFallbackReason | null;
};

const intentCache = new Map<string, CachedAiExtraction>();
const circuit: CircuitState = {
  consecutiveFailures: 0,
  cooldownUntil: 0,
  reason: null,
};

function getSearchModelName(): string {
  const configured = process.env.AI_SEARCH_MODEL?.trim();
  return configured && configured.length <= 80 ? configured : DEFAULT_SEARCH_MODEL;
}

function sanitizeStringArray(value: unknown, maxItems = 10): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const cleaned = item
      .trim()
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}\s&-]/gu, "")
      .replace(/\s+/g, " ")
      .slice(0, 48);
    if (cleaned.length >= 2) unique.add(cleaned);
    if (unique.size >= maxItems) break;
  }
  return Array.from(unique);
}

function buildIntentCacheKey(query: string): string {
  return query.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function getCachedExtraction(query: string): CachedAiExtraction | null {
  const key = buildIntentCacheKey(query);
  const entry = intentCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.loadedAt > INTENT_CACHE_TTL_MS) {
    intentCache.delete(key);
    return null;
  }
  intentCache.delete(key);
  intentCache.set(key, entry);
  return entry;
}

function setCachedExtraction(
  query: string,
  value: Omit<CachedAiExtraction, "loadedAt">,
) {
  const key = buildIntentCacheKey(query);
  if (intentCache.size >= INTENT_CACHE_MAX) {
    const oldestKey = intentCache.keys().next().value;
    if (oldestKey) intentCache.delete(oldestKey);
  }
  intentCache.set(key, { ...value, loadedAt: Date.now() });
}

function applyAiExtraction(
  baseIntent: SearchIntent,
  aiData: CachedAiExtraction,
): SearchIntent {
  return {
    ...baseIntent,
    keywords: Array.from(
      new Set([...baseIntent.keywords, ...aiData.keywords.slice(0, 4)]),
    ),
    expandedKeywords: Array.from(
      new Set([...baseIntent.expandedKeywords, ...aiData.keywords]),
    ),
    categories: Array.from(
      new Set([...baseIntent.categories, ...aiData.categories]),
    ),
    wantsNearby: aiData.wantsNearby || baseIntent.wantsNearby,
    wantsFastQueue: aiData.wantsFastQueue || baseIntent.wantsFastQueue,
    summary: aiData.summary || baseIntent.summary,
    source: "ai",
  };
}

function parseRetryAfterMs(error: unknown): number | null {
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
    return Math.min(10 * 60_000, Math.max(15_000, Math.round(asSeconds * 1000)));
  }
  if (typeof raw === "string") {
    const parsedDate = Date.parse(raw);
    if (Number.isFinite(parsedDate)) {
      const diff = parsedDate - Date.now();
      if (diff > 0) {
        return Math.min(10 * 60_000, Math.max(15_000, diff));
      }
    }
  }
  return null;
}

function classifyGeminiFailure(error: unknown): {
  reason: SearchFallbackReason;
  cooldownMs: number;
  message: string;
} {
  const retryAfterMs = parseRetryAfterMs(error);
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const upper = raw.toUpperCase();

  if (
    upper.includes("API_KEY_INVALID") ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("GERMINI_API_KEY") ||
    upper.includes("NOT CONFIGURED") ||
    upper.includes("401") ||
    upper.includes("403")
  ) {
    return { reason: "config", cooldownMs: 5 * 60_000, message: FALLBACK_NOTICE };
  }
  if (upper.includes("QUOTA") || upper.includes("BILLING") || upper.includes("CREDITS")) {
    return {
      reason: "quota",
      cooldownMs: retryAfterMs ?? 5 * 60_000,
      message: FALLBACK_NOTICE,
    };
  }
  if (
    upper.includes("RESOURCE_EXHAUSTED") ||
    upper.includes("429") ||
    upper.includes("RATE LIMIT")
  ) {
    return {
      reason: "rate_limit",
      cooldownMs: retryAfterMs ?? 60_000,
      message: FALLBACK_NOTICE,
    };
  }
  if (upper.includes("TIMEOUT") || upper.includes("ABORT") || upper.includes("TIMED OUT")) {
    return { reason: "timeout", cooldownMs: 25_000, message: FALLBACK_NOTICE };
  }
  if (
    upper.includes("JSON") ||
    upper.includes("INVALID RESPONSE") ||
    upper.includes("EMPTY RESPONSE")
  ) {
    return { reason: "invalid_response", cooldownMs: 0, message: FALLBACK_NOTICE };
  }
  if (
    upper.includes("FETCH") ||
    upper.includes("NETWORK") ||
    upper.includes("ENOTFOUND") ||
    upper.includes("ECONN")
  ) {
    return { reason: "network", cooldownMs: 20_000, message: FALLBACK_NOTICE };
  }
  return { reason: "unavailable", cooldownMs: 30_000, message: FALLBACK_NOTICE };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`AI_SEARCH_TIMEOUT after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function extractIntentWithGemini(
  query: string,
  catalogCategories: string[],
): Promise<CachedAiExtraction> {
  const categoryList = catalogCategories.slice(0, 24).join(", ") || "General services";

  const systemInstruction =
    "You are BuzAid Smart Search intent parser. Map a customer's everyday need, complaint, slang, or typo to concise search keywords and relevant service categories. Never invent business names, prices, or addresses. Return JSON only.";

  const prompt = `Query: "${query}"\nCatalog categories: ${categoryList}\nExtract up to 8 relevant lowercase service keywords, up to 3 matching categories, proximity intent (wantsNearby), short-queue intent (wantsFastQueue), and a friendly summary under 12 words.`;

  const ai = getGeminiClient();
  const interaction = await withTimeout(
    ai.interactions.create({
      model: getSearchModelName(),
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            keywords: { type: "array", items: { type: "string" } },
            categories: { type: "array", items: { type: "string" } },
            wantsNearby: { type: "boolean" },
            wantsFastQueue: { type: "boolean" },
            summary: { type: "string" },
          },
          required: ["keywords", "categories", "wantsNearby", "wantsFastQueue", "summary"],
        },
      },
    }),
    AI_TIMEOUT_MS,
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("Empty response from AI search.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Invalid JSON response from AI search.");
  }

  if (!isRecord(parsed)) {
    throw new Error("Invalid response structure from AI search.");
  }

  return {
    loadedAt: Date.now(),
    keywords: sanitizeStringArray(parsed.keywords, 8),
    categories: sanitizeStringArray(parsed.categories, 4),
    wantsNearby: parsed.wantsNearby === true,
    wantsFastQueue: parsed.wantsFastQueue === true,
    summary:
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 100)
        : "",
  };
}

function isSimpleShortQuery(query: string): boolean {
  const words = query.trim().split(/\s+/).filter(Boolean);
  return words.length === 1 && words[0].length <= 16;
}

export async function POST(request: Request) {
  const startedAt = performance.now();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "A valid JSON request body is required." },
      { status: 400 },
    );
  }

  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "Invalid search request payload." },
      { status: 400 },
    );
  }

  const rawQuery =
    typeof body.query === "string"
      ? body.query.trim().slice(0, MAX_QUERY_LENGTH)
      : "";
  const aiEnabled = body.aiEnabled === true;
  const selectedCategory =
    typeof body.category === "string" ? body.category.trim().slice(0, 80) : "";
  const offset = clampSearchInt(body.offset, 0, 0, 500);
  const limit = clampSearchInt(
    body.limit,
    DEFAULT_SEARCH_LIMIT,
    1,
    MAX_SEARCH_LIMIT,
  );
  const coordinates = readSearchCoordinates(body.latitude, body.longitude);
  const skipAiExpansion = body.skipAi === true;

  const baseIntent = parseSearchIntent(rawQuery);
  const aiAvailable = hasGeminiConfig();
  const supabase = await createClient();

  // Fast path if a caller sends aiEnabled:false here — zero Gemini work, direct SQL Fast Search
  if (!rawQuery || !aiEnabled) {
    const dbStart = performance.now();
    try {
      const loaded = await searchProjectsFastDb(supabase, {
        query: rawQuery,
        keywords: baseIntent.keywords,
        selectedCategory,
      });
      const dbMs = performance.now() - dbStart;
      const rankStart = performance.now();
      const ranked = rankAndFilterProjects(loaded.candidates, baseIntent, {
        selectedCategory,
        coordinates,
      });
      const sliced = ranked.slice(offset, offset + limit);
      const nextOffset = offset + sliced.length;
      const rankMs = performance.now() - rankStart;
      const totalMs = performance.now() - startedAt;

      const response: SearchApiResponse = {
        items: sliced,
        total: ranked.length,
        offset,
        limit,
        hasMore: nextOffset < ranked.length,
        nextOffset,
        categories: loaded.categories,
        intent: baseIntent,
        aiUsed: false,
        aiAvailable,
        aiFallback: false,
        aiSkippedReason: rawQuery ? "disabled" : "empty",
        aiSummary: baseIntent.summary || undefined,
        suggestions:
          ranked.length === 0
            ? buildBroaderSuggestions(loaded.categories, baseIntent)
            : undefined,
        cached: loaded.cached,
      };
      return NextResponse.json(response, {
        headers: {
          "Server-Timing": `db;dur=${dbMs.toFixed(1)}, rank;dur=${rankMs.toFixed(1)}, total;dur=${totalMs.toFixed(1)}`,
        },
      });
    } catch (error) {
      console.error("Search catalog load failed:", error);
      return NextResponse.json(
        { error: "Could not load businesses right now. Please try again." },
        { status: 500 },
      );
    }
  }

  let activeIntent: SearchIntent = baseIntent;
  let aiUsed = false;
  let aiFallback = false;
  let aiFallbackReason: SearchFallbackReason | undefined;
  let aiSkippedReason: SearchApiResponse["aiSkippedReason"];
  let aiError: string | undefined;
  let aiMs = 0;
  let intentWasCached = false;
  let candidates: SearchProjectCandidate[] = [];
  let categories: string[] = [];
  let catalogWasCached = false;

  const canTryAi =
    !skipAiExpansion &&
    offset === 0 &&
    !isSimpleShortQuery(rawQuery) &&
    aiAvailable &&
    Date.now() >= circuit.cooldownUntil;

  const cachedExtraction =
    !skipAiExpansion && offset === 0 ? getCachedExtraction(rawQuery) : null;

  const dbStart = performance.now();

  if (cachedExtraction) {
    // Instant intent hit — only load catalog!
    try {
      const loaded = await loadCatalogCached(supabase);
      candidates = loaded.candidates;
      categories = loaded.categories;
      catalogWasCached = loaded.cached;
      activeIntent = applyAiExtraction(baseIntent, cachedExtraction);
      aiUsed = true;
      intentWasCached = true;
    } catch (error) {
      console.error("Search catalog load failed:", error);
      return NextResponse.json(
        { error: "Could not load businesses right now. Please try again." },
        { status: 500 },
      );
    }
  } else if (canTryAi && baseIntent.isNaturalLanguage) {
    // Run database catalog fetch AND Gemini intent extraction IN PARALLEL
    // (cuts total AI Search latency by the entire database roundtrip!)
    const knownCategories = await loadCategoriesCached(supabase).catch(() => []);
    const aiStart = performance.now();
    const [catalogResult, aiResult] = await Promise.allSettled([
      loadCatalogCached(supabase),
      extractIntentWithGemini(rawQuery, knownCategories),
    ]);
    aiMs = performance.now() - aiStart;

    if (catalogResult.status === "rejected") {
      console.error("Search catalog load failed:", catalogResult.reason);
      return NextResponse.json(
        { error: "Could not load businesses right now. Please try again." },
        { status: 500 },
      );
    }

    candidates = catalogResult.value.candidates;
    categories = catalogResult.value.categories;
    catalogWasCached = catalogResult.value.cached;

    if (aiResult.status === "fulfilled") {
      const extracted = aiResult.value;
      circuit.consecutiveFailures = 0;
      circuit.cooldownUntil = 0;
      circuit.reason = null;
      setCachedExtraction(rawQuery, {
        keywords: extracted.keywords,
        categories: extracted.categories,
        wantsNearby: extracted.wantsNearby,
        wantsFastQueue: extracted.wantsFastQueue,
        summary: extracted.summary,
      });
      activeIntent = applyAiExtraction(baseIntent, extracted);
      aiUsed = true;
    } else {
      const failure = classifyGeminiFailure(aiResult.reason);
      circuit.consecutiveFailures += 1;
      if (
        failure.reason === "rate_limit" ||
        failure.reason === "quota" ||
        failure.reason === "config" ||
        circuit.consecutiveFailures >= 3
      ) {
        circuit.cooldownUntil = Date.now() + Math.max(failure.cooldownMs, 25_000);
        circuit.reason = failure.reason;
      }
      aiFallback = true;
      aiFallbackReason = failure.reason;
      aiError = failure.message;
    }
  } else {
    // Load catalog first so direct business/service matches skip Gemini completely
    try {
      const loaded = await loadCatalogCached(supabase);
      candidates = loaded.candidates;
      categories = loaded.categories;
      catalogWasCached = loaded.cached;
    } catch (error) {
      console.error("Search catalog load failed:", error);
      return NextResponse.json(
        { error: "Could not load businesses right now. Please try again." },
        { status: 500 },
      );
    }

    if (skipAiExpansion || offset > 0) {
      aiSkippedReason = undefined;
    } else if (hasStrongDirectMatch(candidates, rawQuery)) {
      aiSkippedReason = "direct_match";
    } else if (isSimpleShortQuery(rawQuery) && !baseIntent.isNaturalLanguage) {
      const previewMatches = rankAndFilterProjects(candidates, baseIntent, {
        selectedCategory,
        coordinates,
      });
      if (previewMatches.length > 0) {
        aiSkippedReason = "short_query";
      } else if (!aiAvailable) {
        aiFallback = true;
        aiFallbackReason = "config";
        aiError = FALLBACK_NOTICE;
      } else if (Date.now() < circuit.cooldownUntil) {
        aiFallback = true;
        aiFallbackReason = circuit.reason ?? "rate_limit";
        aiSkippedReason = "cooldown";
        aiError = FALLBACK_NOTICE;
      } else {
        const aiStart = performance.now();
        try {
          const extracted = await extractIntentWithGemini(rawQuery, categories);
          aiMs = performance.now() - aiStart;
          circuit.consecutiveFailures = 0;
          circuit.cooldownUntil = 0;
          circuit.reason = null;
          setCachedExtraction(rawQuery, {
            keywords: extracted.keywords,
            categories: extracted.categories,
            wantsNearby: extracted.wantsNearby,
            wantsFastQueue: extracted.wantsFastQueue,
            summary: extracted.summary,
          });
          activeIntent = applyAiExtraction(baseIntent, extracted);
          aiUsed = true;
        } catch (error) {
          aiMs = performance.now() - aiStart;
          const failure = classifyGeminiFailure(error);
          circuit.consecutiveFailures += 1;
          if (
            failure.reason === "rate_limit" ||
            failure.reason === "quota" ||
            failure.reason === "config" ||
            circuit.consecutiveFailures >= 3
          ) {
            circuit.cooldownUntil = Date.now() + Math.max(failure.cooldownMs, 25_000);
            circuit.reason = failure.reason;
          }
          aiFallback = true;
          aiFallbackReason = failure.reason;
          aiError = failure.message;
        }
      }
    } else if (!aiAvailable) {
      aiFallback = true;
      aiFallbackReason = "config";
      aiError = FALLBACK_NOTICE;
    } else if (Date.now() < circuit.cooldownUntil) {
      aiFallback = true;
      aiFallbackReason = circuit.reason ?? "rate_limit";
      aiSkippedReason = "cooldown";
      aiError = FALLBACK_NOTICE;
    } else {
      const aiStart = performance.now();
      try {
        const extracted = await extractIntentWithGemini(rawQuery, categories);
        aiMs = performance.now() - aiStart;
        circuit.consecutiveFailures = 0;
        circuit.cooldownUntil = 0;
        circuit.reason = null;
        setCachedExtraction(rawQuery, {
          keywords: extracted.keywords,
          categories: extracted.categories,
          wantsNearby: extracted.wantsNearby,
          wantsFastQueue: extracted.wantsFastQueue,
          summary: extracted.summary,
        });
        activeIntent = applyAiExtraction(baseIntent, extracted);
        aiUsed = true;
      } catch (error) {
        aiMs = performance.now() - aiStart;
        const failure = classifyGeminiFailure(error);
        circuit.consecutiveFailures += 1;
        if (
          failure.reason === "rate_limit" ||
          failure.reason === "quota" ||
          failure.reason === "config" ||
          circuit.consecutiveFailures >= 3
        ) {
          circuit.cooldownUntil = Date.now() + Math.max(failure.cooldownMs, 25_000);
          circuit.reason = failure.reason;
        }
        aiFallback = true;
        aiFallbackReason = failure.reason;
        aiError = failure.message;
      }
    }
  }

  const dbMs = Math.max(0, performance.now() - dbStart - aiMs);
  const rankStart = performance.now();

  const finalRanked = rankAndFilterProjects(candidates, activeIntent, {
    selectedCategory,
    coordinates,
  });

  const sliced = finalRanked.slice(offset, offset + limit);
  const nextOffset = offset + sliced.length;
  const suggestions =
    finalRanked.length === 0
      ? buildBroaderSuggestions(categories, activeIntent)
      : undefined;

  const rankMs = performance.now() - rankStart;
  const totalMs = performance.now() - startedAt;

  const response: SearchApiResponse = {
    items: sliced,
    total: finalRanked.length,
    offset,
    limit,
    hasMore: nextOffset < finalRanked.length,
    nextOffset,
    categories,
    intent: activeIntent,
    aiUsed,
    aiAvailable,
    aiFallback,
    aiFallbackReason,
    aiSkippedReason,
    aiError,
    aiSummary: activeIntent.summary || undefined,
    suggestions,
    cached: catalogWasCached && (intentWasCached || !aiUsed),
  };

  return NextResponse.json(response, {
    headers: {
      "Server-Timing": `db;dur=${dbMs.toFixed(1)}, ai;dur=${aiMs.toFixed(1)}, rank;dur=${rankMs.toFixed(1)}, total;dur=${totalMs.toFixed(1)}`,
    },
  });
}
