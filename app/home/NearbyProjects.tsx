"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  LocateFixed,
  MapPin,
  Search,
  Sparkles,
  Store,
  Users,
  X,
} from "lucide-react";
import { useNearbyProjects } from "@/hooks/useNearbyProjects";
import { useApp } from "@/lib/useApp";
import type { Database, NearbyProject } from "@/types";

type Coordinates = { latitude: number; longitude: number };

type ServicePreview = {
  id: string;
  name: string;
  price: number | null;
  peopleInQueue: number;
  peopleServed: number;
  subServices: Array<{ id: string; name: string; price: number | null }>;
};

type ProjectListing = {
  id: string;
  businessName: string;
  businessLogo: string | null;
  category: string;
  description: string | null;
  location: string;
  distanceMeters: number | null;
  latitude: number | null;
  longitude: number | null;
  peopleInQueue: number;
  peopleServed: number;
  services: ServicePreview[];
  createdAt: string | null;
};

type NearbyProjectsProps = {
  supabase: SupabaseClient<Database>;
};

const LOCATION_PREFERENCE_KEY = "buzaid-location-preference";

function formatDistance(distanceMeters: number): string {
  return distanceMeters < 1000
    ? `${Math.round(distanceMeters)} m away`
    : `${(distanceMeters / 1000).toFixed(1)} km away`;
}

function getLogoUrl(
  supabase: SupabaseClient<Database>,
  logoPath: string,
): string {
  if (/^(\/|https?:\/\/)/i.test(logoPath)) return logoPath;
  return supabase.storage.from("attachments").getPublicUrl(logoPath).data.publicUrl;
}

function toProjectListing(
  project: NearbyProject,
  supabase: SupabaseClient<Database>,
): ProjectListing {
  return {
    id: project.id,
    businessName: project.business_name,
    businessLogo: project.business_logo
      ? getLogoUrl(supabase, project.business_logo)
      : null,
    category: project.category,
    description: project.description,
    location:
      [project.suburb, project.village, project.town, project.city]
        .find((place) => place?.trim())?.trim() || "Location not provided",
    distanceMeters: project.distance_meters,
    latitude: project.latitude,
    longitude: project.longitude,
    peopleInQueue: project.people_in_queue,
    peopleServed: project.people_served,
    services: project.services.map((service) => ({
      id: service.id,
      name: service.service_name,
      price: service.price,
      peopleInQueue: service.people_in_queue,
      peopleServed: service.people_served,
      subServices: service.service_sub.map((subService) => ({
        id: subService.id,
        name: subService.name,
        price: subService.price,
      })),
    })),
    createdAt: project.created_at,
  };
}

function matchesFilters(
  project: ProjectListing,
  search: string,
  selectedCategory: string,
): boolean {
  if (selectedCategory !== "All categories" && project.category !== selectedCategory) {
    return false;
  }
  const normalizedSearch = search.trim().toLocaleLowerCase();
  if (!normalizedSearch) return true;
  return [
    project.businessName,
    project.category,
    project.description ?? "",
    project.location,
    ...project.services.flatMap((service) => [
      service.name,
      ...service.subServices.map((subService) => subService.name),
    ]),
  ].some((value) => value.toLocaleLowerCase().includes(normalizedSearch));
}

function ProjectCard({
  project,
  layout = "carousel",
}: {
  project: ProjectListing;
  layout?: "carousel" | "grid";
}) {
  const router = useRouter();
  const { userId, authReady } = useApp();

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
      className={`group flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-lg hover:shadow-blue-900/5 dark:border-slate-700 dark:bg-[#111C2E] dark:hover:border-blue-500/50 ${
        layout === "carousel"
          ? "w-[245px] shrink-0 snap-start sm:w-[275px]"
          : "w-full"
      }`}
    >
      <div
        className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-blue-50 dark:bg-slate-800 ${
          layout === "grid" ? "h-40" : "h-44"
        }`}
      >
        {project.businessLogo ? (
          <Image
            src={project.businessLogo}
            alt=""
            fill
            unoptimized
            sizes={
              layout === "grid"
                ? "(max-width: 479px) 100vw, (max-width: 1023px) 50vw, (max-width: 1279px) 33vw, 25vw"
                : "275px"
            }
            className="object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-blue-600 shadow-sm dark:bg-slate-700 dark:text-blue-300">
            <Store size={30} aria-hidden="true" />
          </span>
        )}
        {project.distanceMeters !== null && (
          <span className="absolute bottom-2 left-2 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-sm dark:bg-slate-950/90 dark:text-slate-100">
            {formatDistance(project.distanceMeters)}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="truncate text-base font-bold text-slate-900 dark:text-white">
          {project.businessName}
        </p>
        <p className="mt-1 truncate text-sm text-slate-500 dark:text-slate-400">
          {project.category} · {project.location}
        </p>
        <p className="mt-2 min-h-10 line-clamp-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
          {project.services.slice(0, 3).map((service) => service.name).join(" · ")}
          {project.services.length > 3 && " …"}
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-700">
          <span className="flex min-w-0 items-center gap-1.5 truncate text-slate-600 dark:text-slate-300">
            <Users size={14} className="shrink-0 text-blue-600 dark:text-blue-400" />
            {project.peopleInQueue} waiting
          </span>
          <span className="shrink-0 font-medium text-slate-500 dark:text-slate-400">
            {project.services.length} service{project.services.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>
    </Link>
  );
}

function ProjectCarousel({
  title,
  description,
  projects,
}: {
  title: string;
  description: string;
  projects: ProjectListing[];
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  if (projects.length === 0) return null;

  const scroll = (direction: -1 | 1) => {
    scrollRef.current?.scrollBy({ left: direction * 320, behavior: "smooth" });
  };

  return (
    <section className="mt-9" aria-label={title}>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            {title}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {description}
          </p>
        </div>
        <div className="hidden shrink-0 gap-2 sm:flex">
          <button
            type="button"
            aria-label={`Scroll ${title} left`}
            onClick={() => scroll(-1)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-600 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-300"
          >
            <ArrowLeft size={17} />
          </button>
          <button
            type="button"
            aria-label={`Scroll ${title} right`}
            onClick={() => scroll(1)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-blue-300 hover:text-blue-600 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-300"
          >
            <ArrowRight size={17} />
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="scrollbar-hide flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain pb-2"
      >
        {projects.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </div>
    </section>
  );
}

function ProjectGrid({
  title,
  description,
  projects,
}: {
  title: string;
  description: string;
  projects: ProjectListing[];
}) {
  if (projects.length === 0) return null;

  return (
    <section className="mt-9" aria-label={title}>
      <div className="mb-4">
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
          {title}
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {description}
        </p>
      </div>
      <div className="grid grid-cols-1 items-stretch gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {projects.map((project) => (
          <ProjectCard key={project.id} project={project} layout="grid" />
        ))}
      </div>
    </section>
  );
}

function DiscoverySkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading businesses"
      aria-busy="true"
      className="mt-9 space-y-9"
    >
      <span className="sr-only">Finding nearby businesses and loading services...</span>
      {["Recommended", "Suggestions"].map((section) => (
        <section key={section} aria-hidden="true">
          <div className="h-6 w-40 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
          <div className="mt-2 h-4 w-64 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="scrollbar-hide mt-4 flex gap-4 overflow-hidden">
            {[0, 1, 2, 3].map((card) => (
              <div
                key={card}
                className="w-[245px] shrink-0 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 sm:w-[275px]"
              >
                <div className="h-44 animate-pulse bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-3 p-4">
                  <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-3 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      <section aria-hidden="true">
        <div className="h-7 w-32 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
        <div className="mt-2 h-4 w-64 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        <div className="mt-4 grid grid-cols-1 items-stretch gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((card) => (
            <div
              key={card}
              className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700"
            >
              <div className="h-40 animate-pulse bg-slate-200 dark:bg-slate-800" />
              <div className="space-y-3 p-4">
                <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
                <div className="h-3 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function geolocationMessage(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) {
    return "Location permission was denied. You can still browse all businesses.";
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return "Your location is unavailable right now. You can still browse all businesses.";
  }
  return "Your location could not be determined. You can still browse all businesses.";
}

export default function NearbyProjects({ supabase }: NearbyProjectsProps) {
  const router = useRouter();
  const { userId } = useApp();
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [category, setCategory] = useState("All categories");
  const [showLocationDialog, setShowLocationDialog] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState("");
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const searchNavigatingRef = useRef(false);
  const openSmartSearch = (typedQuery = "") => {
    if (searchNavigatingRef.current) return;
    searchNavigatingRef.current = true;
    const params = new URLSearchParams();
    const cleaned = typedQuery.trim();
    if (cleaned) params.set("q", cleaned);
    if (category && category !== "All categories") {
      params.set("category", category);
    }
    router.push(params.toString() ? `/search?${params.toString()}` : "/search");
    window.setTimeout(() => {
      searchNavigatingRef.current = false;
    }, 600);
  };
  const {
    projects: nearbyProjectData,
    loading,
    loadingMore,
    hasMore,
    error: loadError,
    queueWarning,
    nearbyWarning,
    loadMore,
    refresh,
  } = useNearbyProjects({
    latitude: coordinates?.latitude ?? null,
    longitude: coordinates?.longitude ?? null,
    userId,
  });
  const projects = useMemo(
    () => nearbyProjectData.map((project) => toProjectListing(project, supabase)),
    [nearbyProjectData, supabase],
  );

  const requestLocation = useCallback(() => {
    setLocationError("");
    setLocationLoading(true);
    if (!navigator.geolocation) {
      setLocationError(
        "This browser does not support location. You can still browse all businesses.",
      );
      setLocationLoading(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoordinates({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setLocationLoading(false);
      },
      (error) => {
        setLocationError(geolocationMessage(error));
        setCoordinates(null);
        setLocationLoading(false);
      },
      { enableHighAccuracy: false, maximumAge: 300_000 },
    );
  }, []);

  useEffect(() => {
    let preference: string | null = null;
    try {
      preference = window.localStorage.getItem(LOCATION_PREFERENCE_KEY);
    } catch (error) {
      console.error("Could not read the saved location preference:", error);
    }

    if (preference === "granted") {
      requestLocation();
    } else {
      if (preference !== "declined") setShowLocationDialog(true);
    }
  }, [requestLocation]);

  const savePreference = (preference: "granted" | "declined") => {
    try {
      window.localStorage.setItem(LOCATION_PREFERENCE_KEY, preference);
    } catch (error) {
      console.error("Could not save the location preference:", error);
    }
  };

  const filteredProjects = useMemo(
    () => projects.filter((project) => matchesFilters(project, "", category)),
    [projects, category],
  );
  const categories = useMemo(
    () => [
      "All categories",
      ...new Set(projects.map((project) => project.category).filter(Boolean)),
    ],
    [projects],
  );
  const recommendedProjects = filteredProjects.slice(0, 6);
  const suggestedProjects = filteredProjects.slice(6, 13);
  const remainingProjects = filteredProjects.slice(13);

  useEffect(() => {
    const target = loadMoreSentinelRef.current;
    if (!target || !hasMore || loading || loadingMore) return;
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore();
      },
      { root: null, rootMargin: "350px 0px", threshold: 0 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, loadMore]);

  const declineLocation = () => {
    savePreference("declined");
    setShowLocationDialog(false);
  };
  const enableLocation = () => {
    savePreference("granted");
    setShowLocationDialog(false);
    requestLocation();
  };

  return (
    <section
      id="nearby-projects"
      className="mx-auto w-full max-w-6xl px-4 pb-32 pt-3 sm:px-6 sm:pt-4 lg:px-8"
    >
      <div className="mx-auto max-w-2xl">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              const inputEl = event.currentTarget.elements.namedItem(
                "home-search",
              ) as HTMLInputElement | null;
              openSmartSearch(inputEl?.value ?? "");
            }}
            className="group flex h-[52px] min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-[#E2E8F0] bg-white pl-4 pr-1.5 shadow-sm transition hover:border-blue-300 focus-within:border-[#2563EB] focus-within:ring-4 focus-within:ring-[#2563EB]/12 dark:border-[#253247] dark:bg-[#111C2E] dark:shadow-none dark:hover:border-blue-500/50 dark:focus-within:border-[#2563EB]"
          >
            <Search
              size={18}
              aria-hidden="true"
              className="shrink-0 text-[#64748B] transition group-focus-within:text-[#2563EB] dark:text-[#94A3B8] dark:group-focus-within:text-blue-400"
            />
            <input
              name="home-search"
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              onClick={(event) => openSmartSearch(event.currentTarget.value)}
              onChange={(event) => openSmartSearch(event.target.value)}
              placeholder="Search businesses or describe what you need..."
              aria-label="Search businesses, services, or describe what you need"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#0F172A] outline-none placeholder:text-[#64748B] dark:text-[#F8FAFC] dark:placeholder:text-[#94A3B8] [&::-webkit-search-cancel-button]:hidden"
            />
            <button
              type="submit"
              aria-label="Open smart AI search"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 text-xs font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>AI</span>
            </button>
          </form>

          {categories.length > 1 && (
            <label className="relative block w-full sm:w-44 sm:shrink-0">
              <span className="sr-only">Filter by business category</span>
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className="h-[52px] w-full appearance-none rounded-2xl border border-[#E2E8F0] bg-white px-4 pr-10 text-sm font-medium text-[#0F172A] shadow-sm outline-none transition hover:border-blue-300 focus:border-[#2563EB] focus:ring-4 focus:ring-[#2563EB]/12 dark:border-[#253247] dark:bg-[#111C2E] dark:text-[#F8FAFC] dark:shadow-none dark:hover:border-blue-500/50"
              >
                {categories.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={17}
                aria-hidden="true"
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#64748B] dark:text-[#94A3B8]"
              />
            </label>
          )}
        </div>
      </div>

      {coordinates && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <MapPin size={14} className="text-blue-600 dark:text-blue-400" />
          Businesses are ordered from closest to farthest and loaded 5 at a time
        </p>
      )}
      {locationLoading && (
        <p role="status" className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Getting your location and updating nearby order…
        </p>
      )}
      {locationError && (
        <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          {locationError}
        </p>
      )}
      {queueWarning && (
        <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Queue counts could not be loaded. Business listings are still available.
        </p>
      )}
      {nearbyWarning && (
        <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Nearby ordering is unavailable: {nearbyWarning}. All businesses are
          still shown.
        </p>
      )}
      {loadError && (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          <p>Businesses could not be loaded: {loadError}</p>
          <button
            type="button"
            onClick={() =>
              void (projects.length > 0 ? loadMore() : refresh())
            }
            className="mt-3 font-semibold underline underline-offset-2"
          >
            Try again
          </button>
        </div>
      )}

      {loading ? (
        <DiscoverySkeleton />
      ) : projects.length === 0 && !loadError ? (
        <div className="mt-10 rounded-2xl border border-dashed border-slate-300 px-5 py-10 text-center dark:border-slate-700">
          <Store size={28} className="mx-auto text-slate-400" aria-hidden="true" />
          <p className="mt-3 font-semibold text-slate-800 dark:text-slate-100">
            {coordinates ? "No nearby businesses found" : "No businesses to show yet"}
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {coordinates
              ? "Try again later or browse without location."
              : "Check back soon or try a different search."}
          </p>
        </div>
      ) : category !== "All categories" ? (
        <ProjectCarousel
          title="Search results"
          description={`${filteredProjects.length} loaded businesses match your filters`}
          projects={filteredProjects}
        />
      ) : (
        <>
          <ProjectCarousel
            title={coordinates ? "Recommended near you" : "Recommended"}
            description={
              coordinates
                ? "The 6 closest businesses"
                : "The first 6 businesses in the directory"
            }
            projects={recommendedProjects}
          />
          <ProjectCarousel
            title="Suggestions"
            description="The next 7 businesses in the distance order"
            projects={suggestedProjects}
          />
          <ProjectGrid
            title="Popular"
            description="More businesses, ordered from closest to farthest"
            projects={remainingProjects}
          />
        </>
      )}

      {category !== "All categories" &&
        filteredProjects.length === 0 &&
        !loading &&
        !loadError && (
        <p className="mt-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No matching businesses in the businesses loaded so far. More results
          will be checked as you scroll.
        </p>
      )}

      <div
        ref={loadMoreSentinelRef}
        className="h-4 w-full"
        aria-hidden="true"
      />

      {loadingMore && (
        <div
          role="status"
          className="flex items-center justify-center gap-3 py-8 text-slate-500 dark:text-slate-400"
        >
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
          <span className="text-sm">Finding more nearby businesses...</span>
        </div>
      )}

      {hasMore && !loadingMore && (
        <div className="flex justify-center py-6">
          <button
            type="button"
            onClick={() => void loadMore()}
            className="rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            Load More Businesses
          </button>
        </div>
      )}

      {!loading && !loadingMore && !hasMore && projects.length > 0 && (
        <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          You have discovered all businesses available here.
        </p>
      )}

      {showLocationDialog && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
          onClick={declineLocation}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="location-dialog-title"
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#111C2E] sm:p-7"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <MapPin size={23} aria-hidden="true" />
              </span>
              <button
                type="button"
                aria-label="Close location prompt"
                onClick={declineLocation}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <h2 id="location-dialog-title" className="mt-5 text-xl font-bold text-slate-950 dark:text-white">
              Find services close to you
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
              Allow Buzaid to use your location to show nearby businesses in distance order. If you skip, you can still browse and search all available listings.
            </p>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={declineLocation}
                className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Not now
              </button>
              <button
                type="button"
                onClick={enableLocation}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                <LocateFixed size={17} aria-hidden="true" />
                Use my location
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
