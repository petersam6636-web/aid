import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  getGeminiClient,
  getGeminiModelName,
  hasGeminiConfig,
  mapGeminiError,
} from "@/lib/ai/gemini-server";
import {
  parseSearchIntent,
  rankAndFilterProjects,
  type Coordinates,
  type SearchApiResponse,
  type SearchIntent,
  type SearchProjectCandidate,
  type SearchServiceItem,
} from "@/lib/search/intent";
import type { Database } from "@/types";

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const MAX_CANDIDATES = 120;
const MAX_QUERY_LENGTH = 200;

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
): Promise<{ candidates: SearchProjectCandidate[]; categories: string[] }> {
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
    return { candidates: [], categories: [] };
  }

  const [servicesResult, queuesResult] = await Promise.all([
    supabase
      .from("services")
      .select("id,project_id,service_name,category,price")
      .in("project_id", projectIds),
    supabase
      .from("service_queues")
      .select("project_id,service_id,served,cancelled")
      .in("project_id", projectIds),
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
  const queueRows = queuesResult.error ? [] : (queuesResult.data ?? []);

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

  const queueByService = new Map<string, { waiting: number; served: number }>();
  const queueByProject = new Map<string, { waiting: number; served: number }>();
  for (const q of queueRows) {
    const waiting = !q.served && !q.cancelled ? 1 : 0;
    const served = q.served ? 1 : 0;

    const existingService = queueByService.get(q.service_id) ?? { waiting: 0, served: 0 };
    queueByService.set(q.service_id, {
      waiting: existingService.waiting + waiting,
      served: existingService.served + served,
    });

    const existingProject = queueByProject.get(q.project_id) ?? { waiting: 0, served: 0 };
    queueByProject.set(q.project_id, {
      waiting: existingProject.waiting + waiting,
      served: existingProject.served + served,
    });
  }

  const servicesByProject = new Map<string, SearchServiceItem[]>();
  for (const svc of serviceRows) {
    const list = servicesByProject.get(svc.project_id) ?? [];
    const counts = queueByService.get(svc.id) ?? { waiting: 0, served: 0 };
    list.push({
      id: svc.id,
      name: svc.service_name,
      category: svc.category,
      price: typeof svc.price === "number" ? svc.price : null,
      peopleInQueue: counts.waiting,
      peopleServed: counts.served,
      subServices: subByService.get(svc.id) ?? [],
    });
    servicesByProject.set(svc.project_id, list);
  }

  const categorySet = new Set<string>();
  const candidates: SearchProjectCandidate[] = projectRows.map((p) => {
    if (p.category) categorySet.add(p.category);
    const projectCounts = queueByProject.get(p.id) ?? { waiting: 0, served: 0 };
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
      peopleInQueue: projectCounts.waiting,
      peopleServed: projectCounts.served,
      createdAt: p.created_at,
      services: servicesByProject.get(p.id) ?? [],
    };
  });

  return {
    candidates,
    categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
  };
}

function buildCompactCatalogSummary(candidates: SearchProjectCandidate[]): string {
  const categorySet = new Set<string>();
  const serviceSet = new Set<string>();

  for (const project of candidates) {
    if (project.category) categorySet.add(project.category);
    for (const service of project.services.slice(0, 8)) {
      if (service.name) serviceSet.add(service.name);
      for (const sub of service.subServices.slice(0, 4)) {
        if (sub.name) serviceSet.add(sub.name);
      }
    }
  }

  return [
    `Available categories: ${Array.from(categorySet).slice(0, 20).join(", ") || "General services"}`,
    `Sample services: ${Array.from(serviceSet).slice(0, 60).join(", ") || "None listed"}`,
  ].join("\n");
}

function sanitizeStringArray(value: unknown, maxItems = 12): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().toLocaleLowerCase().slice(0, 60);
    if (cleaned.length >= 2) unique.add(cleaned);
    if (unique.size >= maxItems) break;
  }
  return Array.from(unique);
}

async function refineIntentWithGemini(
  query: string,
  baseIntent: SearchIntent,
  candidates: SearchProjectCandidate[],
  hasCoordinates: boolean,
): Promise<SearchIntent> {
  const catalogSummary = buildCompactCatalogSummary(candidates);

  const systemInstruction = `You are Buzaid Smart Search. Understand a customer's natural-language request for local businesses and services (e.g. salons, barbershops, clinics, hospitals, restaurants, repair shops, auto care, laundry, beauty & wellness).
Extract clean search keywords, matching catalog categories, proximity intent, and queue-speed intent.
Use ONLY concepts genuinely relevant to the customer's query. Keep the summary friendly and concise (under 14 words).`;

  const prompt = `Customer query: "${query}"
Customer location available: ${hasCoordinates ? "yes" : "no"}

${catalogSummary}

Return structured search intent to help find the best matching businesses and services.`;

  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: getGeminiModelName(),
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
          keywords: {
            type: "array",
            items: { type: "string" },
          },
          categories: {
            type: "array",
            items: { type: "string" },
          },
          wantsNearby: { type: "boolean" },
          wantsFastQueue: { type: "boolean" },
          summary: { type: "string" },
        },
        required: ["keywords", "categories", "wantsNearby", "wantsFastQueue", "summary"],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("Empty response from AI search.");
  }

  const parsed = JSON.parse(rawText) as {
    keywords?: unknown;
    categories?: unknown;
    wantsNearby?: unknown;
    wantsFastQueue?: unknown;
    summary?: unknown;
  };

  const aiKeywords = sanitizeStringArray(parsed.keywords, 12);
  const aiCategories = sanitizeStringArray(parsed.categories, 6);
  const wantsNearby =
    parsed.wantsNearby === true || baseIntent.wantsNearby;
  const wantsFastQueue =
    parsed.wantsFastQueue === true || baseIntent.wantsFastQueue;
  const summary =
    typeof parsed.summary === "string" && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 120)
      : baseIntent.summary;

  return {
    ...baseIntent,
    keywords: Array.from(new Set([...baseIntent.keywords, ...aiKeywords.slice(0, 5)])),
    expandedKeywords: Array.from(
      new Set([...baseIntent.expandedKeywords, ...aiKeywords]),
    ),
    categories: Array.from(
      new Set([
        ...baseIntent.categories,
        ...aiCategories.map((cat) => cat.trim()),
      ]),
    ),
    wantsNearby,
    wantsFastQueue,
    summary,
    source: "ai",
  };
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

  try {
    const supabase = await createClient();
    const loaded = await loadSearchCandidates(supabase);
    candidates = loaded.candidates;
    categories = loaded.categories;
  } catch (error) {
    console.error("Search catalog load failed:", error);
    return NextResponse.json(
      { error: "Could not load businesses right now. Please try again." },
      { status: 500 },
    );
  }

  const baseIntent = parseSearchIntent(rawQuery);
  let activeIntent: SearchIntent = baseIntent;
  let aiUsed = false;
  let aiError: string | undefined;
  const aiAvailable = hasGeminiConfig();

  // Only invoke Gemini on the first chunk (offset === 0) to keep pagination instant and cheap
  if (rawQuery && !skipAiExpansion && offset === 0) {
    if (aiEnabled) {
      if (!aiAvailable) {
        aiError =
          "AI Search is not configured yet (missing GERMINI_API_KEY). Showing smart local results instead.";
      } else {
        try {
          activeIntent = await refineIntentWithGemini(
            rawQuery,
            baseIntent,
            candidates,
            Boolean(coordinates),
          );
          aiUsed = true;
        } catch (error) {
          const mapped = mapGeminiError(error);
          aiError = mapped.message;
        }
      }
    } else if (aiAvailable && baseIntent.isNaturalLanguage) {
      // Lightweight automatic AI refinement for natural-language queries even when toggle is off
      try {
        activeIntent = await refineIntentWithGemini(
          rawQuery,
          baseIntent,
          candidates,
          Boolean(coordinates),
        );
        aiUsed = true;
      } catch {
        // Keep instant local smart intent when AI toggle was not explicitly requested
      }
    }
  }

  const ranked = rankAndFilterProjects(candidates, activeIntent, {
    selectedCategory,
    coordinates,
  });

  const sliced = ranked.slice(offset, offset + limit);
  const nextOffset = offset + sliced.length;

  const response: SearchApiResponse = {
    items: sliced,
    total: ranked.length,
    offset,
    limit,
    hasMore: nextOffset < ranked.length,
    nextOffset,
    categories,
    intent: activeIntent,
    aiUsed,
    aiAvailable,
    aiError,
    aiSummary: activeIntent.summary || undefined,
  };

  return NextResponse.json(response);
}
