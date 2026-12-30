import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
  clampSearchInt,
  isRecord,
  readSearchCoordinates,
  searchProjectsFastDb,
} from "@/lib/search/db";
import {
  buildBroaderSuggestions,
  parseSearchIntent,
  rankAndFilterProjects,
  type SearchApiResponse,
} from "@/lib/search/intent";

const MAX_QUERY_LENGTH = 200;

/**
 * Dedicated Traditional Fast Search API.
 * Strictly zero Gemini / @google/genai imports, zero AI quota dependency,
 * direct parallel Supabase queries with safe PostgREST filtering.
 */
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

  const intent = parseSearchIntent(rawQuery);
  const dbStart = performance.now();

  let candidates;
  let categories: string[] = [];
  let cached = false;

  try {
    const supabase = await createClient();
    const loaded = await searchProjectsFastDb(supabase, {
      query: rawQuery,
      keywords: intent.keywords,
      selectedCategory,
    });
    candidates = loaded.candidates;
    categories = loaded.categories;
    cached = loaded.cached;
  } catch (error) {
    console.error("Fast search database load failed:", error);
    return NextResponse.json(
      { error: "Could not load businesses right now. Please try again." },
      { status: 500 },
    );
  }

  const dbMs = performance.now() - dbStart;
  const rankStart = performance.now();

  const ranked = rankAndFilterProjects(candidates, intent, {
    selectedCategory,
    coordinates,
  });

  const sliced = ranked.slice(offset, offset + limit);
  const nextOffset = offset + sliced.length;
  const suggestions =
    ranked.length === 0 ? buildBroaderSuggestions(categories, intent) : undefined;

  const rankMs = performance.now() - rankStart;
  const totalMs = performance.now() - startedAt;

  const response: SearchApiResponse = {
    items: sliced,
    total: ranked.length,
    offset,
    limit,
    hasMore: nextOffset < ranked.length,
    nextOffset,
    categories,
    intent,
    aiUsed: false,
    aiAvailable: false,
    aiFallback: false,
    aiSkippedReason: rawQuery ? "disabled" : "empty",
    aiSummary: intent.summary || undefined,
    suggestions,
    cached,
  };

  return NextResponse.json(response, {
    headers: {
      "Server-Timing": `db;dur=${dbMs.toFixed(1)}, rank;dur=${rankMs.toFixed(1)}, total;dur=${totalMs.toFixed(1)}`,
    },
  });
}
