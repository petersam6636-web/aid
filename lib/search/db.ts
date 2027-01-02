import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types";
import type {
  Coordinates,
  SearchProjectCandidate,
  SearchServiceItem,
} from "@/lib/search/intent";

export const DEFAULT_SEARCH_LIMIT = 5;
export const MAX_SEARCH_LIMIT = 10;
const MAX_CATALOG_PROJECTS = 120;
const MAX_FAST_PROJECTS = 60;
const CATALOG_CACHE_TTL_MS = 60_000;
const CATALOG_STALE_MAX_MS = 5 * 60_000;
const CATEGORY_CACHE_TTL_MS = 2 * 60_000;

const COMPACT_PROJECT_COLUMNS =
  "id,business_name,business_logo,category,description,country,city,town,village,suburb,latitude,longitude,created_at";
const COMPACT_SERVICE_COLUMNS = "id,project_id,service_name,category,price";
const COMPACT_SUB_COLUMNS = "id,service_id,name,price";

type CachedCatalog = {
  loadedAt: number;
  candidates: SearchProjectCandidate[];
  categories: string[];
  isComplete: boolean;
};

type CachedCategories = {
  loadedAt: number;
  categories: string[];
};

let catalogCache: CachedCatalog | null = null;
let categoryCache: CachedCategories | null = null;
let catalogInFlight: Promise<CachedCatalog> | null = null;

export function invalidateSearchCatalogCache(): void {
  catalogCache = null;
  categoryCache = null;
  catalogInFlight = null;
}

export function getCachedCategoriesSync(): string[] {
  if (categoryCache && Date.now() - categoryCache.loadedAt < CATALOG_STALE_MAX_MS) {
    return categoryCache.categories;
  }
  if (catalogCache && Date.now() - catalogCache.loadedAt < CATALOG_STALE_MAX_MS) {
    return catalogCache.categories;
  }
  return [];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function clampSearchInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const num =
    typeof value === "number" && Number.isFinite(value)
      ? Math.floor(value)
      : fallback;
  return Math.min(max, Math.max(min, num));
}

export function readSearchCoordinates(
  latRaw: unknown,
  lngRaw: unknown,
): Coordinates | null {
  if (
    typeof latRaw !== "number" ||
    typeof lngRaw !== "number" ||
    !Number.isFinite(latRaw) ||
    !Number.isFinite(lngRaw)
  ) {
    return null;
  }
  if (latRaw < -90 || latRaw > 90 || lngRaw < -180 || lngRaw > 180) {
    return null;
  }
  return { latitude: latRaw, longitude: lngRaw };
}

/**
 * Strips characters with special meaning in PostgREST `.or()` / `ILIKE` expressions
 * so user input can never alter filter structure.
 */
export function sanitizePostgrestTerm(raw: string): string {
  return raw
    .replace(/[%_\\,()*"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
}

function resolveLogoUrl(
  supabase: SupabaseClient<Database>,
  logoPath: string | null,
): string | null {
  if (!logoPath) return null;
  if (/^(\/|https?:\/\/)/i.test(logoPath)) return logoPath;
  return supabase.storage.from("attachments").getPublicUrl(logoPath).data
    .publicUrl;
}

type RawProjectRow = {
  id: string;
  business_name: string;
  business_logo: string | null;
  category: string;
  description: string | null;
  country: string | null;
  city: string | null;
  town: string | null;
  village: string | null;
  suburb: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: string | null;
};

type RawServiceRow = {
  id: string;
  project_id: string;
  service_name: string;
  category: string;
  price: number | null;
};

type RawSubRow = {
  id: string;
  service_id: string;
  name: string;
  price: number | null;
};

function assembleCandidates(
  supabase: SupabaseClient<Database>,
  projectRows: RawProjectRow[],
  serviceRows: RawServiceRow[],
  subRows: RawSubRow[],
  queueRows: Array<{ project_id: string; service_id: string }>,
): SearchProjectCandidate[] {
  const subByService = new Map<
    string,
    Array<{ id: string; name: string; price: number | null }>
  >();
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
    waitingByService.set(
      q.service_id,
      (waitingByService.get(q.service_id) ?? 0) + 1,
    );
    waitingByProject.set(
      q.project_id,
      (waitingByProject.get(q.project_id) ?? 0) + 1,
    );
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

  return projectRows.map((p) => {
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
}

async function hydrateProjectsByRows(
  supabase: SupabaseClient<Database>,
  projectRows: RawProjectRow[],
): Promise<SearchProjectCandidate[]> {
  const projectIds = projectRows.map((p) => p.id);
  if (projectIds.length === 0) return [];

  const [servicesResult, activeQueuesResult] = await Promise.all([
    supabase
      .from("services")
      .select(COMPACT_SERVICE_COLUMNS)
      .in("project_id", projectIds),
    supabase
      .from("service_queues")
      .select("project_id,service_id")
      .in("project_id", projectIds)
      .eq("served", false)
      .eq("cancelled", false),
  ]);

  const serviceRows = servicesResult.error
    ? []
    : ((servicesResult.data ?? []) as RawServiceRow[]);
  const serviceIds = serviceRows.map((s) => s.id);

  const subServicesResult =
    serviceIds.length > 0
      ? await supabase
          .from("service_sub")
          .select(COMPACT_SUB_COLUMNS)
          .in("service_id", serviceIds)
      : { data: [], error: null };

  const subRows = subServicesResult.error
    ? []
    : ((subServicesResult.data ?? []) as RawSubRow[]);
  const queueRows = activeQueuesResult.error
    ? []
    : (activeQueuesResult.data ?? []);

  return assembleCandidates(supabase, projectRows, serviceRows, subRows, queueRows);
}

export async function loadCategoriesCached(
  supabase: SupabaseClient<Database>,
): Promise<string[]> {
  if (categoryCache && Date.now() - categoryCache.loadedAt < CATEGORY_CACHE_TTL_MS) {
    return categoryCache.categories;
  }
  if (catalogCache && Date.now() - catalogCache.loadedAt < CATEGORY_CACHE_TTL_MS) {
    categoryCache = {
      loadedAt: catalogCache.loadedAt,
      categories: catalogCache.categories,
    };
    return catalogCache.categories;
  }

  const { data, error } = await supabase
    .from("project")
    .select("category")
    .limit(MAX_CATALOG_PROJECTS);

  if (error) {
    return categoryCache?.categories ?? [];
  }

  const set = new Set<string>();
  for (const row of data ?? []) {
    if (typeof row.category === "string" && row.category.trim()) {
      set.add(row.category.trim());
    }
  }
  const categories = Array.from(set).sort((a, b) => a.localeCompare(b));
  categoryCache = { loadedAt: Date.now(), categories };
  return categories;
}

async function refreshCatalogCache(
  supabase: SupabaseClient<Database>,
): Promise<CachedCatalog> {
  if (catalogInFlight) return catalogInFlight;

  const promise = (async () => {
    const { data: projects, error: projectError } = await supabase
      .from("project")
      .select(COMPACT_PROJECT_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(MAX_CATALOG_PROJECTS);

    if (projectError) {
      throw new Error(projectError.message || "Could not load businesses.");
    }

    const projectRows = (projects ?? []) as RawProjectRow[];
    const candidates = await hydrateProjectsByRows(supabase, projectRows);
    const categorySet = new Set<string>();
    for (const p of projectRows) {
      if (p.category) categorySet.add(p.category);
    }
    const categories = Array.from(categorySet).sort((a, b) => a.localeCompare(b));

    const now = Date.now();
    const entry: CachedCatalog = {
      loadedAt: now,
      candidates,
      categories,
      isComplete: projectRows.length < MAX_CATALOG_PROJECTS,
    };
    catalogCache = entry;
    categoryCache = { loadedAt: now, categories };
    return entry;
  })();

  catalogInFlight = promise;
  try {
    return await promise;
  } finally {
    if (catalogInFlight === promise) {
      catalogInFlight = null;
    }
  }
}

export async function loadCatalogCached(
  supabase: SupabaseClient<Database>,
): Promise<{
  candidates: SearchProjectCandidate[];
  categories: string[];
  cached: boolean;
}> {
  if (catalogCache) {
    const age = Date.now() - catalogCache.loadedAt;
    if (age < CATALOG_CACHE_TTL_MS) {
      return {
        candidates: catalogCache.candidates,
        categories: catalogCache.categories,
        cached: true,
      };
    }
    if (age < CATALOG_STALE_MAX_MS) {
      // Stale-while-revalidate: serve instantly and refresh in background
      void refreshCatalogCache(supabase).catch(() => undefined);
      return {
        candidates: catalogCache.candidates,
        categories: catalogCache.categories,
        cached: true,
      };
    }
  }

  const entry = await refreshCatalogCache(supabase);
  return {
    candidates: entry.candidates,
    categories: entry.categories,
    cached: false,
  };
}

/**
 * Direct PostgreSQL Fast Search — ZERO Gemini imports or calls.
 * Pushes case-insensitive partial matching across project, services, and service_sub
 * in parallel, and only hydrates matching businesses (not the entire directory).
 */
export async function searchProjectsFastDb(
  supabase: SupabaseClient<Database>,
  params: {
    query: string;
    keywords: string[];
    selectedCategory?: string;
  },
): Promise<{
  candidates: SearchProjectCandidate[];
  categories: string[];
  cached: boolean;
  strategy: "catalog_cache" | "direct_sql" | "fuzzy_fallback";
}> {
  const cleanedQuery = sanitizePostgrestTerm(params.query);
  const hasCategoryFilter =
    Boolean(params.selectedCategory) &&
    params.selectedCategory !== "All categories";

  // Empty browse mode uses the warm compact catalog cache immediately
  if (!cleanedQuery) {
    const loaded = await loadCatalogCached(supabase);
    return { ...loaded, strategy: "catalog_cache" };
  }

  // If the full directory is already warm in memory, avoid extra DB round trips per keystroke
  if (
    catalogCache?.isComplete &&
    Date.now() - catalogCache.loadedAt < CATALOG_STALE_MAX_MS
  ) {
    const loaded = await loadCatalogCached(supabase);
    return { ...loaded, strategy: "catalog_cache" };
  }

  const terms = Array.from(
    new Set(
      [cleanedQuery, ...params.keywords.map(sanitizePostgrestTerm)]
        .filter((term) => term.length >= 2)
        .slice(0, 4),
    ),
  );

  if (terms.length === 0) {
    const loaded = await loadCatalogCached(supabase);
    return { ...loaded, strategy: "catalog_cache" };
  }

  const projectOr = terms
    .flatMap((t) => [
      `business_name.ilike.%${t}%`,
      `category.ilike.%${t}%`,
      `description.ilike.%${t}%`,
      `city.ilike.%${t}%`,
      `town.ilike.%${t}%`,
      `suburb.ilike.%${t}%`,
    ])
    .join(",");

  const serviceOr = terms
    .flatMap((t) => [`service_name.ilike.%${t}%`, `category.ilike.%${t}%`])
    .join(",");

  const subOr = terms.map((t) => `name.ilike.%${t}%`).join(",");

  let projectQuery = supabase
    .from("project")
    .select(COMPACT_PROJECT_COLUMNS)
    .or(projectOr)
    .limit(MAX_FAST_PROJECTS);

  if (hasCategoryFilter && params.selectedCategory) {
    projectQuery = projectQuery.eq("category", params.selectedCategory);
  }

  // Run all 3 table searches + cached category list strictly in parallel
  const [projectsRes, servicesRes, subsRes, categories] = await Promise.all([
    projectQuery,
    supabase
      .from("services")
      .select("project_id")
      .or(serviceOr)
      .limit(120),
    supabase
      .from("service_sub")
      .select("service_id")
      .or(subOr)
      .limit(120),
    loadCategoriesCached(supabase),
  ]);

  if (projectsRes.error) {
    // Graceful fallback to cached catalog scan on transient filter error
    const fallback = await loadCatalogCached(supabase);
    return { ...fallback, strategy: "fuzzy_fallback" };
  }

  const directRows = (projectsRes.data ?? []) as RawProjectRow[];
  const matchedProjectIds = new Set<string>(directRows.map((p) => p.id));

  for (const row of servicesRes.data ?? []) {
    if (row.project_id) matchedProjectIds.add(row.project_id);
  }

  const matchedSubServiceIds = Array.from(
    new Set((subsRes.data ?? []).map((row) => row.service_id).filter(Boolean)),
  );

  // If sub-services matched, fetch their parent project_ids in one tiny query
  if (matchedSubServiceIds.length > 0) {
    const { data: parentServices } = await supabase
      .from("services")
      .select("project_id")
      .in("id", matchedSubServiceIds)
      .limit(120);
    for (const row of parentServices ?? []) {
      if (row.project_id) matchedProjectIds.add(row.project_id);
    }
  }

  // If Postgres ILIKE found zero matches (e.g. a spelling typo like "plumer" or "phoen"),
  // fall back to the warm compact catalog so fuzzy matching rescues typos without Gemini.
  if (matchedProjectIds.size === 0) {
    const fallback = await loadCatalogCached(supabase);
    return { ...fallback, strategy: "fuzzy_fallback" };
  }

  // Fetch full compact project rows only for IDs discovered via services/sub-services
  const missingIds = Array.from(matchedProjectIds).filter(
    (id) => !directRows.some((row) => row.id === id),
  );

  let allProjectRows = directRows;
  if (missingIds.length > 0) {
    let extraQuery = supabase
      .from("project")
      .select(COMPACT_PROJECT_COLUMNS)
      .in("id", missingIds.slice(0, MAX_FAST_PROJECTS));
    if (hasCategoryFilter && params.selectedCategory) {
      extraQuery = extraQuery.eq("category", params.selectedCategory);
    }
    const { data: extraRows } = await extraQuery;
    if (extraRows && extraRows.length > 0) {
      allProjectRows = [...directRows, ...(extraRows as RawProjectRow[])];
    }
  }

  const candidates = await hydrateProjectsByRows(supabase, allProjectRows);
  return {
    candidates,
    categories,
    cached: false,
    strategy: "direct_sql",
  };
}
