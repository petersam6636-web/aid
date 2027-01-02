"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  ArrowLeft,
  Clock,
  LocateFixed,
  MapPin,
  Search,
  Sparkles,
  Store,
  Users,
  X,
} from "lucide-react";
import {
  buildSearchCacheKey,
  mergeUniqueById,
  shouldAutoSwitchToFast,
  shouldRunBackgroundAi,
} from "@/lib/search/client-strategy";
import {
  AI_SEARCH_PREF_EVENT,
  formatDistanceLabel,
  readStoredAiSearchPreference,
  writeStoredAiSearchPreference,
  type Coordinates,
  type SearchApiResponse,
  type SearchIntent,
  type SearchProjectResult,
} from "@/lib/search/intent";
import { useApp } from "@/lib/useApp";

const PAGE_SIZE = 5;
const LOCATION_PREFERENCE_KEY = "buzaid-location-preference";
const RECENT_SEARCHES_KEY = "buzaid-recent-searches";
const MAX_RECENT_SEARCHES = 8;
const CLIENT_CACHE_MAX = 40;
const CLIENT_CACHE_TTL_MS = 60_000;
const CLIENT_AI_TIMEOUT_MS = 2_800;

const SUGGESTED_QUERIES = [
  "My phone battery is damaged",
  "Where can I get my hair braided?",
  "Fix my leaking pipe",
  "Print some documents",
  "I need a barber near me",
  "Laptop repair nearby",
];

type ClientCacheEntry = {
  savedAt: number;
  data: SearchApiResponse;
};

const clientSearchCache = new Map<string, ClientCacheEntry>();

function readClientCache(key: string): SearchApiResponse | null {
  const entry = clientSearchCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > CLIENT_CACHE_TTL_MS) {
    clientSearchCache.delete(key);
    return null;
  }
  clientSearchCache.delete(key);
  clientSearchCache.set(key, entry);
  return entry.data;
}

function writeClientCache(key: string, data: SearchApiResponse) {
  if (clientSearchCache.size >= CLIENT_CACHE_MAX) {
    const oldest = clientSearchCache.keys().next().value;
    if (oldest) clientSearchCache.delete(oldest);
  }
  clientSearchCache.set(key, { savedAt: Date.now(), data });
}

function readRecentSearches(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearch(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed || typeof window === "undefined") return readRecentSearches();
  const existing = readRecentSearches().filter(
    (item) => item.toLocaleLowerCase() !== trimmed.toLocaleLowerCase(),
  );
  const next = [trimmed, ...existing].slice(0, MAX_RECENT_SEARCHES);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors on low-end devices.
  }
  return next;
}

function clearRecentSearchesStorage() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function SearchResultSkeleton() {
  return (
    <div className="flex animate-pulse gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 dark:border-[#253247] dark:bg-[#111C2E]">
      <div className="h-20 w-20 shrink-0 rounded-xl bg-slate-200 dark:bg-slate-800 sm:h-24 sm:w-24" />
      <div className="min-w-0 flex-1 space-y-2.5 py-0.5">
        <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-3 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-3 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="flex gap-2 pt-1">
          <div className="h-5 w-16 rounded-md bg-slate-200 dark:bg-slate-800" />
          <div className="h-5 w-20 rounded-md bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
    </div>
  );
}

const SearchResultCard = memo(function SearchResultCard({
  project,
  eagerImage,
  onSelectProject,
}: {
  project: SearchProjectResult;
  eagerImage: boolean;
  onSelectProject: (event: React.MouseEvent<HTMLAnchorElement>, projectId: string) => void;
}) {
  const displayedServices =
    project.matchedServices.length > 0
      ? project.matchedServices
      : project.services.slice(0, 3).map((service) => service.name);

  return (
    <Link
      href={`/home/${encodeURIComponent(project.id)}`}
      onClick={(event) => onSelectProject(event, project.id)}
      className="group flex gap-3.5 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 transition hover:border-blue-300 hover:bg-[#EFF6FF]/40 dark:border-[#253247] dark:bg-[#111C2E] dark:hover:border-blue-500/50 dark:hover:bg-[#172A46]/60"
    >
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-blue-50 dark:border-[#253247] dark:bg-slate-800 sm:h-24 sm:w-24">
        {project.businessLogo ? (
          <Image
            src={project.businessLogo}
            alt=""
            fill
            unoptimized
            loading={eagerImage ? "eager" : "lazy"}
            sizes="96px"
            className="object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[#2563EB] dark:text-blue-400">
            <Store size={28} aria-hidden="true" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-[#0F172A] group-hover:text-[#2563EB] dark:text-[#F8FAFC] dark:group-hover:text-blue-400 sm:text-base">
              {project.businessName}
            </h3>
            <p className="mt-0.5 truncate text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              {project.category}
            </p>
          </div>
          {project.distanceMeters !== null && (
            <span className="shrink-0 rounded-lg bg-[#EFF6FF] px-2 py-1 text-[11px] font-semibold text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300">
              {formatDistanceLabel(project.distanceMeters)}
            </span>
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin size={12} className="shrink-0 text-[#2563EB] dark:text-blue-400" />
            <span className="truncate">{project.location}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Users size={12} className="shrink-0 text-[#2563EB] dark:text-blue-400" />
            {project.peopleInQueue === 0
              ? "No wait"
              : `${project.peopleInQueue} in queue`}
          </span>
        </div>

        {displayedServices.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {displayedServices.slice(0, 3).map((name) => {
              const isMatched = project.matchedServices.includes(name);
              return (
                <span
                  key={name}
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                    isMatched
                      ? "bg-blue-100 text-[#1D4ED8] dark:bg-blue-500/20 dark:text-blue-200"
                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  {name}
                </span>
              );
            })}
            {project.services.length > 3 && (
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                +{project.services.length - 3} more
              </span>
            )}
          </div>
        )}

        {project.matchReason && project.matchReason !== project.category && (
          <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-[#2563EB] dark:text-blue-300">
            <Sparkles size={11} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{project.matchReason}</span>
          </p>
        )}
      </div>
    </Link>
  );
});

export default function SmartSearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { userId, authReady } = useApp();

  const initialQuery = searchParams.get("q") ?? "";
  const initialCategory = searchParams.get("category") ?? "All categories";
  const urlAiParam = searchParams.get("ai");

  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory || "All categories");
  const [aiEnabled, setAiEnabled] = useState<boolean>(urlAiParam !== "0");
  const [prefHydrated, setPrefHydrated] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const [results, setResults] = useState<SearchProjectResult[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [emptySuggestions, setEmptySuggestions] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [activeIntent, setActiveIntent] = useState<SearchIntent | null>(null);
  const [aiUsed, setAiUsed] = useState(false);
  const [aiFallback, setAiFallback] = useState(false);
  const [autoSwitchNotice, setAutoSwitchNotice] = useState<string | null>(null);
  const [aiSkippedReason, setAiSkippedReason] =
    useState<SearchApiResponse["aiSkippedReason"]>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [aiRefining, setAiRefining] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiTimeoutRef = useRef<number | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);
  const hasResultsRef = useRef(false);
  const skipNextAutoFetchRef = useRef<string | null>(null);

  const handleSelectProject = useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>, projectId: string) => {
      if (authReady && !userId) {
        event.preventDefault();
        router.push(
          `/register?next=${encodeURIComponent(`/home/${projectId}`)}`,
        );
      }
    },
    [authReady, router, userId],
  );

  // Focus search input and hydrate stored preferences cleanly after mount
  useEffect(() => {
    inputRef.current?.focus();
    queueMicrotask(() => {
      setRecentSearches(readRecentSearches());
      if (urlAiParam === "1") {
        setAiEnabled(true);
      } else if (urlAiParam === "0") {
        setAiEnabled(false);
      } else {
        setAiEnabled(readStoredAiSearchPreference(true));
      }
      setPrefHydrated(true);
    });

    const onPrefChange = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      if (typeof detail === "boolean") {
        setAiEnabled(detail);
      }
    };
    window.addEventListener(AI_SEARCH_PREF_EVENT, onPrefChange);
    return () => {
      window.removeEventListener(AI_SEARCH_PREF_EVENT, onPrefChange);
    };
  }, [urlAiParam]);

  const requestLocation = useCallback((savePref = false) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("Location is not supported by this browser.");
      return;
    }
    setLocationLoading(true);
    setLocationError(null);
    if (savePref && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(LOCATION_PREFERENCE_KEY, "granted");
      } catch {
        // Ignore storage errors.
      }
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoordinates({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setLocationLoading(false);
      },
      () => {
        setLocationError("Could not access your location. Results are still shown.");
        setLocationLoading(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 120_000 },
    );
  }, []);

  // Silently reuse location if already granted on /home
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof navigator === "undefined" ||
      !navigator.geolocation
    ) {
      return;
    }
    try {
      if (window.localStorage.getItem(LOCATION_PREFERENCE_KEY) !== "granted") {
        return;
      }
    } catch {
      return;
    }
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (cancelled) return;
        setCoordinates({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      () => {
        if (cancelled) return;
        setLocationError("Could not access your location. Results are still shown.");
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 120_000 },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep URL synced for refresh / back navigation without blocking typing
  useEffect(() => {
    if (!prefHydrated) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      const trimmed = query.trim();
      if (trimmed) params.set("q", trimmed);
      if (category && category !== "All categories") params.set("category", category);
      params.set("ai", aiEnabled ? "1" : "0");
      window.history.replaceState(null, "", `/search?${params.toString()}`);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, category, aiEnabled, prefHydrated]);

  useEffect(() => {
    hasResultsRef.current = results.length > 0;
  }, [results.length]);

  const applyResponsePayload = useCallback(
    (payload: SearchApiResponse, offset: number, append: boolean, searchText: string) => {
      const shouldSwitch = shouldAutoSwitchToFast(
        payload.aiFallback,
        payload.aiFallbackReason,
      );

      if (shouldSwitch) {
        skipNextAutoFetchRef.current = `${searchText.trim()}::0::${category}::${coordinates?.latitude ?? ""},${coordinates?.longitude ?? ""}`;
      }

      startTransition(() => {
        setCategories(payload.categories ?? []);
        setEmptySuggestions(payload.suggestions ?? []);
        setTotal(payload.total ?? 0);
        setHasMore(Boolean(payload.hasMore));
        setNextOffset(payload.nextOffset ?? offset + (payload.items?.length ?? 0));
        setActiveIntent(payload.intent ?? null);
        setAiUsed(Boolean(payload.aiUsed));
        setAiFallback(Boolean(payload.aiFallback));
        setAiSkippedReason(payload.aiSkippedReason);
        if (shouldSwitch) {
          setAiEnabled(false);
          setAutoSwitchNotice(
            payload.aiFallbackReason === "quota" || payload.aiFallbackReason === "rate_limit"
              ? "AI limit reached — switched to Fast Search"
              : payload.aiFallbackReason === "timeout"
                ? "AI took too long — switched to Fast Search"
                : "Switched to Fast Search",
          );
        } else if (payload.aiUsed) {
          setAutoSwitchNotice(null);
        }
        setResults((prev) =>
          append
            ? mergeUniqueById(prev, payload.items ?? [])
            : (payload.items ?? []),
        );
      });
    },
    [category, coordinates],
  );

  const runBackgroundAiRefinement = useCallback(
    async ({
      searchText,
      requestId,
      bypassCache,
    }: {
      searchText: string;
      requestId: number;
      bypassCache: boolean;
    }) => {
      const aiCacheKey = buildSearchCacheKey({
        mode: "ai",
        query: searchText,
        category,
        latitude: coordinates?.latitude,
        longitude: coordinates?.longitude,
        offset: 0,
      });

      if (!bypassCache) {
        const cachedAi = readClientCache(aiCacheKey);
        if (cachedAi && requestId === requestIdRef.current) {
          applyResponsePayload(cachedAi, 0, false, searchText);
          return;
        }
      }

      aiAbortRef.current?.abort();
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
        aiTimeoutRef.current = null;
      }
      const aiController = new AbortController();
      aiAbortRef.current = aiController;
      let timedOut = false;
      setAiRefining(true);

      aiTimeoutRef.current = window.setTimeout(() => {
        if (requestId === requestIdRef.current) {
          timedOut = true;
          aiController.abort();
          skipNextAutoFetchRef.current = `${searchText.trim()}::0::${category}::${coordinates?.latitude ?? ""},${coordinates?.longitude ?? ""}`;
          setAiRefining(false);
          setAiFallback(true);
          setAiEnabled(false);
          setAutoSwitchNotice("AI took too long — switched to Fast Search");
        }
      }, CLIENT_AI_TIMEOUT_MS);

      try {
        const res = await fetch("/api/ai/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: aiController.signal,
          body: JSON.stringify({
            query: searchText,
            aiEnabled: true,
            category,
            latitude: coordinates?.latitude ?? null,
            longitude: coordinates?.longitude ?? null,
            offset: 0,
            limit: PAGE_SIZE,
            skipAi: false,
          }),
        });

        const payload = (await res.json().catch(() => null)) as
          | (SearchApiResponse & { error?: string })
          | null;

        if (timedOut || requestId !== requestIdRef.current) {
          return;
        }

        if (res.status === 429) {
          skipNextAutoFetchRef.current = `${searchText.trim()}::0::${category}::${coordinates?.latitude ?? ""},${coordinates?.longitude ?? ""}`;
          setAiFallback(true);
          setAiEnabled(false);
          setAutoSwitchNotice("AI limit reached — switched to Fast Search");
          return;
        }

        if (!res.ok || !payload) {
          return;
        }

        writeClientCache(aiCacheKey, payload);
        // Only overwrite the already-visible fast results when AI added value or fast results were empty
        if (payload.aiUsed || payload.aiFallback || payload.total > 0) {
          applyResponsePayload(payload, 0, false, searchText);
        }
      } catch (error) {
        if (timedOut || (error as { name?: string })?.name === "AbortError") {
          return;
        }
        // Keep already-displayed instant fast results silently on transient AI errors
      } finally {
        if (aiTimeoutRef.current !== null) {
          window.clearTimeout(aiTimeoutRef.current);
          aiTimeoutRef.current = null;
        }
        if (requestId === requestIdRef.current) {
          setAiRefining(false);
        }
      }
    },
    [applyResponsePayload, category, coordinates],
  );

  const fetchChunk = useCallback(
    async ({
      searchText,
      offset,
      append,
      skipAi = false,
      aiOverride,
      bypassCache = false,
    }: {
      searchText: string;
      offset: number;
      append: boolean;
      skipAi?: boolean;
      aiOverride?: boolean;
      bypassCache?: boolean;
    }) => {
      const effectiveAi = aiOverride ?? aiEnabled;
      const shouldTryAi = effectiveAi && Boolean(searchText) && !skipAi && offset === 0;
      const fastCacheKey = buildSearchCacheKey({
        mode: "fast",
        query: searchText,
        category,
        latitude: coordinates?.latitude,
        longitude: coordinates?.longitude,
        offset,
      });
      const aiCacheKey = buildSearchCacheKey({
        mode: "ai",
        query: searchText,
        category,
        latitude: coordinates?.latitude,
        longitude: coordinates?.longitude,
        offset,
      });

      if (!append) {
        abortRef.current?.abort();
        aiAbortRef.current?.abort();
        setAiRefining(false);
      }

      // 0ms client cache hit: prefer cached AI results if AI is ON, otherwise instant fast cache
      if (!bypassCache && !append) {
        const cachedAi = shouldTryAi ? readClientCache(aiCacheKey) : null;
        if (cachedAi) {
          requestIdRef.current += 1;
          setLoadError(null);
          setLoading(false);
          setRefreshing(false);
          applyResponsePayload(cachedAi, offset, false, searchText);
          return;
        }

        const cachedFast = readClientCache(fastCacheKey);
        if (cachedFast) {
          const currentRequestId = ++requestIdRef.current;
          setLoadError(null);
          setLoading(false);
          setRefreshing(false);
          applyResponsePayload(cachedFast, offset, false, searchText);

          if (
            shouldTryAi &&
            shouldRunBackgroundAi({
              aiEnabled: effectiveAi,
              query: searchText,
              fastTotal: cachedFast.total,
              isNaturalLanguage: Boolean(cachedFast.intent?.isNaturalLanguage),
            })
          ) {
            void runBackgroundAiRefinement({
              searchText,
              requestId: currentRequestId,
              bypassCache: false,
            });
          }
          return;
        }
      }

      const controller = new AbortController();
      if (!append) {
        abortRef.current = controller;
      }
      const currentRequestId = ++requestIdRef.current;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoadError(null);
        // Keep existing results mounted while updating to avoid jarring skeleton flashes
        if (hasResultsRef.current) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }
      }

      try {
        // Phase 1: ALWAYS run ultra-fast database/cached search first so results paint immediately
        const res = await fetch("/api/search/fast", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            query: searchText,
            aiEnabled: false,
            category,
            latitude: coordinates?.latitude ?? null,
            longitude: coordinates?.longitude ?? null,
            offset,
            limit: PAGE_SIZE,
            skipAi: true,
          }),
        });

        const payload = (await res.json().catch(() => null)) as
          | (SearchApiResponse & { error?: string })
          | null;

        if (currentRequestId !== requestIdRef.current && !append) {
          return;
        }

        if (!res.ok || !payload) {
          setLoadError(payload?.error || "Could not search right now. Please try again.");
          return;
        }

        if (!append) {
          writeClientCache(fastCacheKey, payload);
        }
        applyResponsePayload(payload, offset, append, searchText);

        // Phase 2: Non-blocking background AI refinement ONLY for natural-language or zero-match queries
        if (
          shouldTryAi &&
          shouldRunBackgroundAi({
            aiEnabled: effectiveAi,
            query: searchText,
            fastTotal: payload.total,
            isNaturalLanguage: Boolean(payload.intent?.isNaturalLanguage),
          })
        ) {
          void runBackgroundAiRefinement({
            searchText,
            requestId: currentRequestId,
            bypassCache,
          });
        }
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") {
          return;
        }
        setLoadError(
          "Connection error while searching. Your search text is saved — please try again.",
        );
      } finally {
        if (append) {
          setLoadingMore(false);
        } else if (currentRequestId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [aiEnabled, applyResponsePayload, category, coordinates, runBackgroundAiRefinement],
  );

  // Trigger snappy debounced two-phase search (80ms typing debounce, 0ms empty browse)
  useEffect(() => {
    if (!prefHydrated) return;
    const trimmed = query.trim();
    const key = `${trimmed}::${aiEnabled ? 1 : 0}::${category}::${coordinates?.latitude ?? ""},${coordinates?.longitude ?? ""}`;
    if (skipNextAutoFetchRef.current === key) {
      skipNextAutoFetchRef.current = null;
      return;
    }

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    const delay = trimmed ? 80 : 0;
    debounceTimerRef.current = window.setTimeout(() => {
      void fetchChunk({ searchText: trimmed, offset: 0, append: false });
    }, delay);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [query, aiEnabled, category, coordinates, prefHydrated, fetchChunk]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      aiAbortRef.current?.abort();
      if (aiTimeoutRef.current !== null) {
        window.clearTimeout(aiTimeoutRef.current);
      }
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    void fetchChunk({
      searchText: query.trim(),
      offset: nextOffset,
      append: true,
      skipAi: true,
    });
  }, [query, fetchChunk, hasMore, loading, loadingMore, nextOffset]);

  // Infinite scroll for 5-project chunks
  useEffect(() => {
    const target = sentinelRef.current;
    if (!target || !hasMore || loading || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadMore();
        }
      },
      { root: null, rootMargin: "280px 0px", threshold: 0 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, loadMore]);

  const toggleAiSearch = (next?: boolean) => {
    const resolved = typeof next === "boolean" ? next : !aiEnabled;
    setAiEnabled(resolved);
    writeStoredAiSearchPreference(resolved);
    setAiFallback(false);
    setAutoSwitchNotice(null);
    inputRef.current?.focus();
  };

  const cancelOngoingSearch = () => {
    abortRef.current?.abort();
    aiAbortRef.current?.abort();
    if (aiTimeoutRef.current !== null) {
      window.clearTimeout(aiTimeoutRef.current);
      aiTimeoutRef.current = null;
    }
    setLoading(false);
    setRefreshing(false);
    setAiRefining(false);
  };

  const submitSearchNow = (rawValue: string, bypassCache = false) => {
    const trimmed = rawValue.trim();
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const key = `${trimmed}::${aiEnabled ? 1 : 0}::${category}::${coordinates?.latitude ?? ""},${coordinates?.longitude ?? ""}`;
    skipNextAutoFetchRef.current = key;
    if (trimmed) {
      setRecentSearches(saveRecentSearch(trimmed));
    }
    void fetchChunk({
      searchText: trimmed,
      offset: 0,
      append: false,
      bypassCache,
    });
  };

  const applyQuickQuery = (value: string) => {
    setQuery(value);
    submitSearchNow(value);
    inputRef.current?.focus();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    submitSearchNow(query);
    inputRef.current?.blur();
  };

  const handleClear = () => {
    setQuery("");
    setAiFallback(false);
    inputRef.current?.focus();
  };

  const handleClearRecent = () => {
    clearRecentSearchesStorage();
    setRecentSearches([]);
  };

  const hasQuery = query.trim().length > 0;
  const displayIntent = activeIntent;
  const isBusy = loading || refreshing || aiRefining;
  const categoryOptions = useMemo(
    () => ["All categories", ...categories],
    [categories],
  );

  const statusBadgeLabel = aiUsed
    ? "AI Search"
    : !aiEnabled
      ? "Fast Search"
      : aiFallback
        ? "Fast Search"
        : aiSkippedReason === "direct_match"
          ? "Instant Match"
          : "Fast Search";

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-24 text-[#0F172A] dark:bg-[#0B1220] dark:text-[#F8FAFC]">
      {/* Sticky full-screen search header */}
      <header className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md dark:border-[#253247] dark:bg-[#080F1C]/95">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-2.5 sm:gap-2.5 sm:px-4">
          <button
            type="button"
            onClick={() => {
              if (window.history.length > 1) {
                router.back();
              } else {
                router.push("/home");
              }
            }}
            aria-label="Back to home"
            className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl text-[#0F172A] transition hover:bg-[#EFF6FF] hover:text-[#2563EB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] dark:text-[#F8FAFC] dark:hover:bg-[#172A46]"
          >
            <ArrowLeft size={20} />
          </button>

          <form
            role="search"
            onSubmit={handleSubmit}
            className="flex min-w-0 flex-1 items-center gap-2"
          >
            <div
              className={`flex h-11 min-w-0 flex-1 items-center rounded-2xl border bg-[#F8FAFC] pl-3 pr-1.5 transition focus-within:bg-white sm:h-12 dark:bg-[#111C2E] dark:focus-within:bg-[#111C2E] ${
                aiEnabled
                  ? "border-[#2563EB]/60 focus-within:border-[#2563EB] focus-within:ring-4 focus-within:ring-[#2563EB]/12"
                  : "border-[#E2E8F0] focus-within:border-[#2563EB] focus-within:ring-4 focus-within:ring-[#2563EB]/12 dark:border-[#253247]"
              }`}
            >
              <Search
                size={17}
                aria-hidden="true"
                className={`shrink-0 ${
                  aiEnabled
                    ? "text-[#2563EB] dark:text-blue-400"
                    : "text-[#64748B] dark:text-[#94A3B8]"
                }`}
              />
              <input
                ref={inputRef}
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={
                  aiEnabled
                    ? "Describe what you need..."
                    : "Search business, service, category..."
                }
                aria-label="Search businesses, services, or describe what you need"
                className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm text-[#0F172A] outline-none placeholder:text-[#64748B] dark:text-[#F8FAFC] dark:placeholder:text-[#94A3B8] [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear search"
                  className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#64748B] transition hover:bg-slate-200/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <X size={15} />
                </button>
              )}

              <button
                type="button"
                aria-pressed={aiEnabled}
                onClick={() => toggleAiSearch()}
                title={
                  aiEnabled
                    ? "AI Search is ON — tap to switch to Fast Search"
                    : "Fast Search is ON — tap to enable AI Search"
                }
                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  aiEnabled
                    ? "bg-[#2563EB] text-white shadow-sm hover:bg-blue-700"
                    : "border border-[#E2E8F0] bg-white text-[#64748B] hover:border-[#2563EB]/50 hover:text-[#2563EB] dark:border-[#253247] dark:bg-[#0B1220] dark:text-[#94A3B8] dark:hover:text-white"
                }`}
              >
                <Sparkles size={12} aria-hidden="true" />
                <span>AI</span>
              </button>
            </div>

            <button
              type="submit"
              className="inline-flex h-11 shrink-0 items-center justify-center rounded-2xl bg-[#2563EB] px-3.5 text-xs font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] sm:h-12 sm:px-4 sm:text-sm"
            >
              Search
            </button>
          </form>
        </div>

        {/* Category chips strip */}
        {categoryOptions.length > 1 && (
          <div className="mx-auto flex max-w-3xl gap-2 overflow-x-auto px-3 pb-2.5 sm:px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {categoryOptions.map((option) => {
              const active = option === category;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setCategory(option)}
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-[#2563EB] text-white"
                      : "border border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:border-blue-300 hover:text-[#0F172A] dark:border-[#253247] dark:bg-[#111C2E] dark:text-[#94A3B8] dark:hover:text-white"
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        )}
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-3 pt-4 sm:px-4">
        {/* Empty query discovery sections */}
        {!hasQuery && (
          <>
            {recentSearches.length > 0 && (
              <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                    <Clock size={13} aria-hidden="true" />
                    Recent searches
                  </h2>
                  <button
                    type="button"
                    onClick={handleClearRecent}
                    className="text-xs font-medium text-[#64748B] transition hover:text-[#DC2626] dark:text-[#94A3B8]"
                  >
                    Clear
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {recentSearches.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => applyQuickQuery(item)}
                      className="rounded-xl bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition hover:bg-[#EFF6FF] hover:text-[#2563EB] dark:bg-[#0B1220] dark:text-[#F8FAFC] dark:hover:bg-[#172A46]"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                  <Sparkles size={13} aria-hidden="true" />
                  {aiEnabled ? "AI Search is ON" : "Fast Search is ON"}
                </h2>
                <button
                  type="button"
                  onClick={() => toggleAiSearch()}
                  className="text-xs font-semibold text-[#2563EB] transition hover:underline dark:text-blue-400"
                >
                  {aiEnabled ? "Switch to Fast Search" : "Enable AI Search"}
                </button>
              </div>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                {aiEnabled
                  ? "Describe your problem in plain English — like a broken screen, leaking pipe, or braiding hair."
                  : "Direct database search without AI — fast lookups by business name, service, category, or keywords."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {SUGGESTED_QUERIES.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => applyQuickQuery(suggestion)}
                    className="rounded-xl border border-blue-200 bg-[#EFF6FF] px-3 py-1.5 text-xs font-medium text-[#1D4ED8] transition hover:border-[#2563EB] hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {/* Active search mode & progress bar */}
        {hasQuery && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-xs dark:border-[#253247] dark:bg-[#111C2E]">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 font-semibold ${
                  aiUsed
                    ? "bg-[#2563EB] text-white"
                    : aiEnabled && !aiFallback
                      ? "bg-[#EFF6FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300"
                      : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                }`}
              >
                <Sparkles size={11} aria-hidden="true" />
                {statusBadgeLabel}
              </span>
              <span className="truncate text-[#64748B] dark:text-[#94A3B8]">
                {aiRefining
                  ? "Refining with AI..."
                  : loading || refreshing
                    ? "Updating results..."
                    : autoSwitchNotice || displayIntent?.summary || `Searching "${query.trim()}"`}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              {isBusy && (
                <button
                  type="button"
                  onClick={cancelOngoingSearch}
                  className="font-semibold text-[#64748B] transition hover:text-[#DC2626] dark:text-[#94A3B8]"
                >
                  Cancel
                </button>
              )}
              {!loading && (
                <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {total} {total === 1 ? "result" : "results"}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Prompt for location when query asks for nearby/closer services */}
        {hasQuery && displayIntent?.wantsNearby && !coordinates && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-[#EFF6FF] px-4 py-3 text-xs text-[#0F172A] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-[#F8FAFC]">
            <span className="flex items-center gap-2">
              <MapPin size={15} className="shrink-0 text-[#2563EB] dark:text-blue-400" />
              Share your location to sort results from closest to farthest.
            </span>
            <button
              type="button"
              onClick={() => requestLocation(true)}
              disabled={locationLoading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
            >
              <LocateFixed size={13} aria-hidden="true" />
              {locationLoading ? "Locating..." : "Use location"}
            </button>
          </div>
        )}

        {locationError && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            {locationError}
          </p>
        )}

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-[#DC2626] dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
          >
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() => submitSearchNow(query, true)}
              className="mt-3 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
            >
              Try again
            </button>
          </div>
        )}

        {/* Results */}
        <section className="space-y-3">
          {!hasQuery && (
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                {coordinates ? "Closest businesses" : "Explore businesses"}
              </h2>
              <span className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Loaded 5 at a time
              </span>
            </div>
          )}

          {loading ? (
            <div className="space-y-3" aria-label="Loading search results">
              {Array.from({ length: 4 }).map((_, index) => (
                <SearchResultSkeleton key={index} />
              ))}
            </div>
          ) : results.length > 0 ? (
            <div
              className={`space-y-3 transition-opacity duration-150 ${
                refreshing ? "opacity-75" : "opacity-100"
              }`}
              aria-busy={refreshing || aiRefining}
            >
              {results.map((project, index) => (
                <SearchResultCard
                  key={project.id}
                  project={project}
                  eagerImage={index < 2}
                  onSelectProject={handleSelectProject}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-10 text-center dark:border-[#253247] dark:bg-[#111C2E]">
              <Store
                size={36}
                aria-hidden="true"
                className="mx-auto text-[#64748B] dark:text-[#94A3B8]"
              />
              <h3 className="mt-3 text-base font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                No matching businesses found
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-xs leading-5 text-[#64748B] dark:text-[#94A3B8]">
                {aiEnabled
                  ? "Try a broader phrase, check another category, or pick one of the suggestions below."
                  : "Try a broader keyword, switch category, or enable AI Search to understand natural language."}
              </p>

              {emptySuggestions.length > 0 && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {emptySuggestions.map((phrase) => (
                    <button
                      key={phrase}
                      type="button"
                      onClick={() => applyQuickQuery(phrase)}
                      className="rounded-xl bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition hover:bg-[#EFF6FF] hover:text-[#2563EB] dark:bg-[#0B1220] dark:text-[#F8FAFC] dark:hover:bg-[#172A46]"
                    >
                      {phrase}
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {!aiEnabled && hasQuery && (
                  <button
                    type="button"
                    onClick={() => toggleAiSearch(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    Enable AI Search
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setCategory("All categories");
                    inputRef.current?.focus();
                  }}
                  className="rounded-xl border border-[#E2E8F0] px-4 py-2 text-xs font-semibold text-[#0F172A] transition hover:bg-[#EFF6FF] dark:border-[#253247] dark:text-[#F8FAFC] dark:hover:bg-[#172A46]"
                >
                  Clear filters
                </button>
              </div>
            </div>
          )}

          {/* Infinite scroll sentinel for next chunk of 5 */}
          <div ref={sentinelRef} className="h-2" />

          {loadingMore && (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-4 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]"
            >
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#2563EB] border-t-transparent" />
              Loading next 5 businesses...
            </div>
          )}

          {hasMore && !loading && !loadingMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={loadMore}
                className="rounded-xl bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700"
              >
                Load 5 more
              </button>
            </div>
          )}

          {!loading && !loadingMore && !hasMore && results.length > 0 && (
            <p className="py-4 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
              Showing all {results.length} matching{" "}
              {results.length === 1 ? "business" : "businesses"}.
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
