import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { getGeminiClient, hasGeminiConfig } from "@/lib/ai/gemini-server";
import {
  buildBroaderSuggestions,
  hasStrongDirectMatch,
  parseSearchIntent,
  rankAndFilterProjects,
  type Coordinates,
  type SearchApiResponse,
  type SearchFallbackReason,
  type SearchIntent,
  type SearchProjectCandidate,
  type SearchServiceItem,
} from "@/lib/search/intent";
import type { Database } from "@/types";

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const MAX_CANDIDATES = 120;
const MAX_QUERY_LENGTH = 200;

const CATALOG_CACHE_TTL_MS = 20_000;
const INTENT_CACHE_TTL_MS = 10 * 60_000;
const INTENT_CACHE_MAX = 300;
const AI_TIMEOUT_MS = 4_500;
const DEFAULT_SEARCH_MODEL = "gemini-3.5-flash-lite";

const FALLBACK_NOTICE =
  "AI search is temporarily unavailable. We've switched to regular search so you can continue finding services.";

type CachedCatalog = {
  loadedAt: number;
  candidates: SearchProjectCandidate[];
  categories: string[];
};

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

let catalogCache: CachedCatalog | null = null;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(max, Math.max(min, num));
}

function readCoordinates(latRaw: unknown, lngRaw: unknown): Coordinates | null {
  const lat = readFiniteNumber(latRaw);
  const lng = readFiniteNumber(lngRaw);
  if (lat === null || lng === null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
}

function resolveLogoUrl(
  supabase: SupabaseClient<Database>,
  logoPath: string | null,
): string | null {
  if (!logoPath) return null;
  if (/^(\/|https?:\/\/)/i.test(logoPath)) return logoPath;
  return supabase.storage.from("attachments").getPublicUrl(logoPath).data.publicUrl;
}

async function loadSearchCandidates(
  supabase: SupabaseClient<Database>,
): Promise<{ candidates: SearchProjectCandidate[]; categories: string[]; cached: boolean }> {
  if (catalogCache && Date.now() - catalogCache.loadedAt < CATALOG_CACHE_TTL_MS) {
    return {
      candidates: catalogCache.candidates,
      categories: catalogCache.categories,
      cached: true,
    };
  }

  const { data: projects, error: projectError } = await supabase
    .from("project")
    .select(
      "id,business_name,business_logo,category,description,country,city,town,village,suburb,latitude,longitude,created_at",
    )
    .order("created_at", { ascending: false })
    .limit(MAX_CANDIDATES);

  if (projectError) {
    throw new Error(projectError.message || "Could not load businesses.");
  }

  const projectRows = projects ?? [];
  const projectIds = projectRows.map((p) => p.id);

  if (projectIds.length === 0) {
    catalogCache = { loadedAt: Date.now(), candidates: [], categories: [] };
    return { candidates: [], categories: [], cached: false };
  }

  // Only fetch active waiting queue entries instead of the entire historical queue table.
  const [servicesResult, activeQueuesResult] = await Promise.all([
    supabase
      .from("services")
      .select("id,project_id,service_name,category,price")
      .in("project_id", projectIds),
    supabase
      .from("service_queues")
      .select("project_id,service_id")
      .in("project_id", projectIds)
      .eq("served", false)
      .eq("cancelled", false),
  ]);

  const serviceRows = servicesResult.error ? [] : (servicesResult.data ?? []);
  const serviceIds = serviceRows.map((s) => s.id);

  const subServicesResult =
    serviceIds.length > 0
      ? await supabase
          .from("service_sub")
          .select("id,service_id,name,price")
          .in("service_id", serviceIds)
      : { data: [], error: null };

  const subRows = subServicesResult.error ? [] : (subServicesResult.data ?? []);
  const queueRows = activeQueuesResult.error ? [] : (activeQueuesResult.data ?? []);

  const subByService = new Map<string, Array<{ id: string; name: string; price: number | null }>>();
  for (const sub of subRows) {
    const list = subByService.get(sub.service_id) ?? [];
    list.push({
      id: sub.id,
      name: sub.name,
      price: typeof sub.price === "number" ? sub.price : null,
    });
    subByService.set(sub.service_id, list);
  }

  const waitingByService = new Map<string, number>();
  const waitingByProject = new Map<string, number>();
  for (const q of queueRows) {
    waitingByService.set(q.service_id, (waitingByService.get(q.service_id) ?? 0) + 1);
    waitingByProject.set(q.project_id, (waitingByProject.get(q.project_id) ?? 0) + 1);
  }

  const servicesByProject = new Map<string, SearchServiceItem[]>();
  for (const svc of serviceRows) {
    const list = servicesByProject.get(svc.project_id) ?? [];
    list.push({
      id: svc.id,
      name: svc.service_name,
      category: svc.category,
      price: typeof svc.price === "number" ? svc.price : null,
      peopleInQueue: waitingByService.get(svc.id) ?? 0,
      peopleServed: 0,
      subServices: subByService.get(svc.id) ?? [],
    });
    servicesByProject.set(svc.project_id, list);
  }

  const categorySet = new Set<string>();
  const candidates: SearchProjectCandidate[] = projectRows.map((p) => {
    if (p.category) categorySet.add(p.category);
    const location =
      [p.suburb, p.village, p.town, p.city]
        .find((part) => typeof part === "string" && part.trim().length > 0)
        ?.trim() || "Location not provided";

    return {
      id: p.id,
      businessName: p.business_name,
      businessLogo: resolveLogoUrl(supabase, p.business_logo),
      category: p.category,
      description: p.description,
      location,
      country: p.country,
      city: p.city,
      town: p.town,
      village: p.village,
      suburb: p.suburb,
      latitude: typeof p.latitude === "number" ? p.latitude : null,
      longitude: typeof p.longitude === "number" ? p.longitude : null,
      distanceMeters: null,
      peopleInQueue: waitingByProject.get(p.id) ?? 0,
      peopleServed: 0,
      createdAt: p.created_at,
      services: servicesByProject.get(p.id) ?? [],
    };
  });

  const categories = Array.from(categorySet).sort((a, b) => a.localeCompare(b));
  catalogCache = { loadedAt: Date.now(), candidates, categories };
  return { candidates, categories, cached: false };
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
  // Refresh LRU position
  intentCache.delete(key);
  intentCache.set(key, entry);
  return entry;
}

function setCachedExtraction(query: string, value: Omit<CachedAiExtraction, "loadedAt">) {
  const key = buildIntentCacheKey(query);
  if (intentCache.size >= INTENT_CACHE_MAX) {
    const oldestKey = intentCache.keys().next().value;
    if (oldestKey) intentCache.delete(oldestKey);
  }
  intentCache.set(key, { ...value, loadedAt: Date.now() });
}

function applyAiExtraction(baseIntent: SearchIntent, aiData: CachedAiExtraction): SearchIntent {
  return {
    ...baseIntent,
    keywords: Array.from(new Set([...baseIntent.keywords, ...aiData.keywords.slice(0, 4)])),
    expandedKeywords: Array.from(
      new Set([...baseIntent.expandedKeywords, ...aiData.keywords]),
    ),
    categories: Array.from(new Set([...baseIntent.categories, ...aiData.categories])),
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
  if (!raw && typeof (headers as { get?: (k: string) => unknown }).get === "function") {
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
    return {
      reason: "config",
      cooldownMs: 5 * 60_000,
      message: FALLBACK_NOTICE,
    };
  }

  if (upper.includes("QUOTA") || upper.includes("BILLING") || upper.includes("CREDITS")) {
    return {
      reason: "quota",
      cooldownMs: retryAfterMs ?? 5 * 60_000,
      message: FALLBACK_NOTICE,
    };
  }

  if (upper.includes("RESOURCE_EXHAUSTED") || upper.includes("429") || upper.includes("RATE LIMIT")) {
    return {
      reason: "rate_limit",
      cooldownMs: retryAfterMs ?? 60_000,
      message: FALLBACK_NOTICE,
    };
  }

  if (upper.includes("TIMEOUT") || upper.includes("ABORT") || upper.includes("TIMED OUT")) {
    return {
      reason: "timeout",
      cooldownMs: 25_000,
      message: FALLBACK_NOTICE,
    };
  }

  if (upper.includes("JSON") || upper.includes("INVALID RESPONSE") || upper.includes("EMPTY RESPONSE")) {
    return {
      reason: "invalid_response",
      cooldownMs: 0,
      message: FALLBACK_NOTICE,
    };
  }

  if (upper.includes("FETCH") || upper.includes("NETWORK") || upper.includes("ENOTFOUND") || upper.includes("ECONN")) {
    return {
      reason: "network",
      cooldownMs: 20_000,
      message: FALLBACK_NOTICE,
    };
  }

  return {
    reason: "unavailable",
    cooldownMs: 30_000,
    message: FALLBACK_NOTICE,
  };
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

  const keywords = sanitizeStringArray(parsed.keywords, 8);
  const categories = sanitizeStringArray(parsed.categories, 4);
  const wantsNearby = parsed.wantsNearby === true;
  const wantsFastQueue = parsed.wantsFastQueue === true;
  const summary =
    typeof parsed.summary === "string" && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 100)
      : "";

  return {
    loadedAt: Date.now(),
    keywords,
    categories,
    wantsNearby,
    wantsFastQueue,
    summary,
  };
}

function isSimpleShortQuery(query: string): boolean {
  const words = query.trim().split(/\s+/).filter(Boolean);
  return words.length === 1 && words[0].length <= 16;
}

export async function POST(request: Request) {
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
    typeof body.query === "string" ? body.query.trim().slice(0, MAX_QUERY_LENGTH) : "";
  const aiEnabled = body.aiEnabled === true;
  const selectedCategory =
    typeof body.category === "string" ? body.category.trim().slice(0, 80) : "";
  const offset = clampInt(body.offset, 0, 0, 500);
  const limit = clampInt(body.limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
  const coordinates = readCoordinates(body.latitude, body.longitude);
  const skipAiExpansion = body.skipAi === true;

  let candidates: SearchProjectCandidate[] = [];
  let categories: string[] = [];
  let catalogWasCached = false;

  try {
    const supabase = await createClient();
    const loaded = await loadSearchCandidates(supabase);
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

  const baseIntent = parseSearchIntent(rawQuery);
  const localRanked = rankAndFilterProjects(candidates, baseIntent, {
    selectedCategory,
    coordinates,
  });

  let activeIntent: SearchIntent = baseIntent;
  let finalRanked = localRanked;
  let aiUsed = false;
  let aiFallback = false;
  let aiFallbackReason: SearchFallbackReason | undefined;
  let aiSkippedReason: SearchApiResponse["aiSkippedReason"];
  let aiError: string | undefined;
  let intentWasCached = false;
  const aiAvailable = hasGeminiConfig();

  // Strict hybrid decision: never call Gemini when disabled, paginating, blank, or already a strong direct match.
  if (!rawQuery) {
    aiSkippedReason = "empty";
  } else if (!aiEnabled) {
    aiSkippedReason = "disabled";
  } else if (skipAiExpansion || offset > 0) {
    aiSkippedReason = undefined;
  } else if (hasStrongDirectMatch(candidates, rawQuery)) {
    aiSkippedReason = "direct_match";
  } else if (isSimpleShortQuery(rawQuery) && localRanked.length > 0 && !baseIntent.isNaturalLanguage) {
    aiSkippedReason = "short_query";
  } else {
    const cachedExtraction = getCachedExtraction(rawQuery);
    if (cachedExtraction) {
      activeIntent = applyAiExtraction(baseIntent, cachedExtraction);
      aiUsed = true;
      intentWasCached = true;
      finalRanked = rankAndFilterProjects(candidates, activeIntent, {
        selectedCategory,
        coordinates,
      });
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
      try {
        const extracted = await extractIntentWithGemini(rawQuery, categories);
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
        finalRanked = rankAndFilterProjects(candidates, activeIntent, {
          selectedCategory,
          coordinates,
        });
      } catch (error) {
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
        // Keep fast local search results intact so the customer is never blocked.
      }
    }
  }

  const sliced = finalRanked.slice(offset, offset + limit);
  const nextOffset = offset + sliced.length;
  const suggestions =
    finalRanked.length === 0 ? buildBroaderSuggestions(categories, activeIntent) : undefined;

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

  return NextResponse.json(response);
}
