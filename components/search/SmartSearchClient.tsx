"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  AlertCircle,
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
  formatDistanceLabel,
  parseSearchIntent,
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

const SUGGESTED_QUERIES = [
  "Salon closer to me",
  "Clinic near me",
  "Fix my phone screen",
  "Good restaurant nearby",
  "Car wash & detailing",
  "Quick haircut no wait",
];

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
    <div className="flex animate-pulse gap-3.5 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-[#253247] dark:bg-[#111C2E]">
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

function SearchResultCard({ project }: { project: SearchProjectResult }) {
  const router = useRouter();
  const { userId, authReady } = useApp();

  const displayedServices =
    project.matchedServices.length > 0
      ? project.matchedServices
      : project.services.slice(0, 3).map((service) => service.name);

  return (
    <Link
      href={`/home/${encodeURIComponent(project.id)}`}
      onClick={(event) => {
        if (authReady && !userId) {
          event.preventDefault();
          router.push(
            `/register?next=${encodeURIComponent(`/home/${project.id}`)}`,
          );
        }
      }}
      className="group flex gap-3.5 rounded-2xl border border-slate-200 bg-white p-3.5 transition hover:border-blue-300 hover:bg-[#EFF6FF]/40 dark:border-[#253247] dark:bg-[#111C2E] dark:hover:border-blue-500/50 dark:hover:bg-[#172A46]/60"
    >
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-blue-50 dark:border-[#253247] dark:bg-slate-800 sm:h-24 sm:w-24">
        {project.businessLogo ? (
          <Image
            src={project.businessLogo}
            alt=""
            fill
            unoptimized
            sizes="96px"
            className="object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-blue-600 dark:text-blue-400">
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
            <span className="shrink-0 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-semibold text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300">
              {formatDistanceLabel(project.distanceMeters)}
            </span>
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin size={12} className="shrink-0 text-blue-600 dark:text-blue-400" />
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
}

export default function SmartSearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialQuery = searchParams.get("q") ?? "";
  const initialCategory = searchParams.get("category") ?? "All categories";
  const initialAi = searchParams.get("ai") === "1";

  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState(initialCategory || "All categories");
  const [aiEnabled, setAiEnabled] = useState(initialAi);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const [results, setResults] = useState<SearchProjectResult[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [activeIntent, setActiveIntent] = useState<SearchIntent | null>(null);
  const [aiUsed, setAiUsed] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  // Use React's useDeferredValue for smooth, jank-free typing on affordable Android devices
  const deferredQuery = useDeferredValue(query);
  const isDeferring = deferredQuery !== query;

  // Instant client-side intent preview before the server response returns
  const liveIntent = useMemo(
    () => parseSearchIntent(deferredQuery),
    [deferredQuery],
  );

  // Auto-focus search input and hydrate recent searches cleanly after mount
  useEffect(() => {
    inputRef.current?.focus();
    queueMicrotask(() => {
      setRecentSearches(readRecentSearches());
    });
  }, []);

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

  // Silently reuse location if the user already granted it on /home
  useEffect(() => {
    if (typeof window === "undefined" || typeof navigator === "undefined" || !navigator.geolocation) {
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

  // Keep URL parameters shallowly synced for refresh/back navigation
  useEffect(() => {
    const params = new URLSearchParams();
    const trimmed = deferredQuery.trim();
    if (trimmed) params.set("q", trimmed);
    if (category && category !== "All categories") params.set("category", category);
    if (aiEnabled) params.set("ai", "1");
    const nextUrl = params.toString() ? `/search?${params.toString()}` : "/search";
    window.history.replaceState(null, "", nextUrl);
  }, [deferredQuery, category, aiEnabled]);

  const fetchChunk = useCallback(
    async ({
      searchText,
      offset,
      append,
      skipAi = false,
    }: {
      searchText: string;
      offset: number;
      append: boolean;
      skipAi?: boolean;
    }) => {
      if (!append) {
        abortRef.current?.abort();
      }
      const controller = new AbortController();
      if (!append) {
        abortRef.current = controller;
      }
      const currentRequestId = ++requestIdRef.current;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setLoadError(null);
      }

      try {
        const res = await fetch("/api/ai/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            query: searchText,
            aiEnabled,
            category,
            latitude: coordinates?.latitude ?? null,
            longitude: coordinates?.longitude ?? null,
            offset,
            limit: PAGE_SIZE,
            skipAi,
          }),
        });

        const payload = (await res.json()) as SearchApiResponse & { error?: string };

        if (currentRequestId !== requestIdRef.current && !append) {
          return;
        }

        if (!res.ok) {
          setLoadError(payload.error || "Could not search right now.");
          return;
        }

        startTransition(() => {
          setCategories(payload.categories ?? []);
          setTotal(payload.total ?? 0);
          setHasMore(Boolean(payload.hasMore));
          setNextOffset(payload.nextOffset ?? offset + (payload.items?.length ?? 0));
          setActiveIntent(payload.intent ?? null);
          setAiUsed(Boolean(payload.aiUsed));
          setAiError(payload.aiError ?? null);
          setResults((prev) => {
            if (!append) return payload.items ?? [];
            const seen = new Set(prev.map((item) => item.id));
            const merged = [...prev];
            for (const item of payload.items ?? []) {
              if (!seen.has(item.id)) {
                seen.add(item.id);
                merged.push(item);
              }
            }
            return merged;
          });
        });
      } catch (error) {
        if ((error as { name?: string })?.name === "AbortError") {
          return;
        }
        setLoadError("Network error while searching. Please try again.");
      } finally {
        if (append) {
          setLoadingMore(false);
        } else if (currentRequestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [aiEnabled, category, coordinates],
  );

  // Trigger debounced chunked search whenever deferred query, AI toggle, category, or location updates
  useEffect(() => {
    const trimmed = deferredQuery.trim();
    const delay = trimmed ? (aiEnabled ? 300 : 180) : 0;
    const timer = window.setTimeout(() => {
      void fetchChunk({ searchText: trimmed, offset: 0, append: false });
    }, delay);

    return () => {
      window.clearTimeout(timer);
    };
  }, [deferredQuery, aiEnabled, category, coordinates, fetchChunk]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    void fetchChunk({
      searchText: deferredQuery.trim(),
      offset: nextOffset,
      append: true,
      skipAi: true,
    });
  }, [deferredQuery, fetchChunk, hasMore, loading, loadingMore, nextOffset]);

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

  const applyQuickQuery = (value: string) => {
    setQuery(value);
    setRecentSearches(saveRecentSearch(value));
    inputRef.current?.focus();
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      setRecentSearches(saveRecentSearch(trimmed));
    }
    void fetchChunk({ searchText: trimmed, offset: 0, append: false });
    inputRef.current?.blur();
  };

  const handleClear = () => {
    setQuery("");
    setAiError(null);
    inputRef.current?.focus();
  };

  const handleClearRecent = () => {
    clearRecentSearchesStorage();
    setRecentSearches([]);
  };

  const hasQuery = query.trim().length > 0;
  const displayIntent = activeIntent ?? (hasQuery ? liveIntent : null);
  const categoryOptions = useMemo(
    () => ["All categories", ...categories],
    [categories],
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-24 text-[#0F172A] dark:bg-[#0B1220] dark:text-[#F8FAFC]">
      {/* Sticky AliExpress/Temu-style full-screen search header */}
      <header className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-md dark:border-[#253247] dark:bg-[#080F1C]/95">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4">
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
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#0F172A] transition hover:bg-[#EFF6FF] hover:text-[#2563EB] dark:text-[#F8FAFC] dark:hover:bg-[#172A46]"
          >
            <ArrowLeft size={20} />
          </button>

          <form
            onSubmit={handleSubmit}
            className="flex min-w-0 flex-1 items-center gap-1.5"
          >
            <div
              className={`relative flex min-w-0 flex-1 items-center rounded-2xl border bg-[#F8FAFC] transition focus-within:bg-white dark:bg-[#111C2E] dark:focus-within:bg-[#111C2E] ${
                aiEnabled
                  ? "border-[#2563EB] ring-2 ring-[#2563EB]/20"
                  : "border-[#E2E8F0] focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#2563EB]/15 dark:border-[#253247]"
              }`}
            >
              <Search
                size={17}
                aria-hidden="true"
                className={`ml-3 shrink-0 ${
                  aiEnabled
                    ? "text-[#2563EB] dark:text-blue-400"
                    : "text-[#64748B] dark:text-[#94A3B8]"
                }`}
              />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={
                  aiEnabled
                    ? "Ask e.g. 'salon closer to me'"
                    : "Search businesses or services..."
                }
                aria-label="Search businesses, services, or ask with AI"
                className="h-11 min-w-0 flex-1 bg-transparent px-2.5 text-sm text-[#0F172A] outline-none placeholder:text-[#64748B] dark:text-[#F8FAFC] dark:placeholder:text-[#94A3B8] [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear search"
                  className="mr-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#64748B] transition hover:bg-slate-200/70 hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <X size={15} />
                </button>
              )}

              {/* Right-side AI Search toggle button inside the search bar */}
              <button
                type="button"
                aria-pressed={aiEnabled}
                onClick={() => {
                  setAiEnabled((prev) => !prev);
                  setAiError(null);
                  inputRef.current?.focus();
                }}
                title={aiEnabled ? "AI Search is ON" : "Turn on AI Search"}
                className={`mr-1.5 inline-flex h-8 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition ${
                  aiEnabled
                    ? "bg-[#2563EB] text-white shadow-sm hover:bg-blue-700"
                    : "border border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#2563EB]/50 hover:text-[#2563EB] dark:border-[#253247] dark:bg-[#0B1220] dark:text-[#F8FAFC] dark:hover:border-blue-500/60"
                }`}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>AI</span>
              </button>
            </div>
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

      <main className="mx-auto max-w-3xl space-y-5 px-3 pt-4 sm:px-4">
        {/* Empty query discovery sections (AliExpress / Temu style) */}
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
                  Try smart search
                </h2>
                <button
                  type="button"
                  onClick={() => setAiEnabled((prev) => !prev)}
                  className="text-xs font-semibold text-[#2563EB] transition hover:underline dark:text-blue-400"
                >
                  {aiEnabled ? "AI mode ON" : "Enable AI mode"}
                </button>
              </div>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                Describe what you need naturally — Buzaid understands your request even without turning AI mode on.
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

        {/* Smart / AI understanding status bar */}
        {hasQuery && displayIntent && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-xs dark:border-[#253247] dark:bg-[#111C2E]">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-0.5 font-semibold ${
                  aiUsed || aiEnabled
                    ? "bg-[#2563EB] text-white"
                    : "bg-[#EFF6FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300"
                }`}
              >
                <Sparkles size={11} aria-hidden="true" />
                {aiUsed ? "AI Search" : "Smart Search"}
              </span>
              <span className="truncate text-[#64748B] dark:text-[#94A3B8]">
                {loading || isDeferring
                  ? "Finding best matches..."
                  : displayIntent.summary}
              </span>
            </div>
            {!loading && (
              <span className="shrink-0 font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                {total} {total === 1 ? "result" : "results"}
              </span>
            )}
          </div>
        )}

        {/* Prompt for location when the query asks for nearby/closer services */}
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

        {/* Honest notice when AI toggle is on but Gemini is unavailable or errored */}
        {aiError && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <span className="flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
              {aiError}
            </span>
            <button
              type="button"
              onClick={() => {
                setAiEnabled(false);
                setAiError(null);
              }}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-[#111C2E] dark:text-amber-100"
            >
              Use fast search
            </button>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-[#DC2626] dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
          >
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() =>
                void fetchChunk({
                  searchText: deferredQuery.trim(),
                  offset: 0,
                  append: false,
                })
              }
              className="mt-3 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
            >
              Try again
            </button>
          </div>
        )}

        {/* Results header */}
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
            <div className="space-y-3">
              {results.map((project) => (
                <SearchResultCard key={project.id} project={project} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-12 text-center dark:border-[#253247] dark:bg-[#111C2E]">
              <Store
                size={36}
                aria-hidden="true"
                className="mx-auto text-[#64748B] dark:text-[#94A3B8]"
              />
              <h3 className="mt-3 text-base font-bold text-[#0F172A] dark:text-[#F8FAFC]">
                No matching businesses found
              </h3>
              <p className="mx-auto mt-1.5 max-w-sm text-xs leading-5 text-[#64748B] dark:text-[#94A3B8]">
                Try a broader keyword, switch to another category, or turn on AI Search to understand what you need.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {!aiEnabled && hasQuery && (
                  <button
                    type="button"
                    onClick={() => setAiEnabled(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    Try AI Search
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setCategory("All categories");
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
