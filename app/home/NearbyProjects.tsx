"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  ArrowRight,
  LocateFixed,
  MapPin,
  Search,
  Sparkles,
  Store,
  Users,
  X,
} from "lucide-react";
import type {
  Database,
  ProjectRow,
  ServicesRow,
  ServiceSubRow,
} from "@/types";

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

type QueueRecord = {
  project_id: string;
  service_id: string;
  served: boolean;
  cancelled: boolean;
};

type NearbyProjectsProps = {
  supabase: SupabaseClient<Database>;
};

const LOCATION_PREFERENCE_KEY = "buzaid-location-preference";
const PROJECT_LIMIT = 50;
const RADIUS_METERS = 50_000;
const PROJECT_CATALOG_CACHE_TTL_MS = 30_000;
let projectCatalogCache: {
  projects: ProjectListing[];
  cachedAt: number;
} | null = null;

function orderProjects(
  projects: ProjectListing[],
  location: Coordinates | null,
): ProjectListing[] {
  const withDistances = projects.map((project) => ({
    ...project,
    distanceMeters:
      location && project.latitude !== null && project.longitude !== null
        ? distanceBetween(location, project.latitude, project.longitude)
        : null,
  }));

  return location
    ? withDistances.sort(
        (left, right) =>
          (left.distanceMeters ?? Number.POSITIVE_INFINITY) -
          (right.distanceMeters ?? Number.POSITIVE_INFINITY),
      )
    : withDistances;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function distanceBetween(
  origin: Coordinates,
  latitude: number,
  longitude: number,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(latitude - origin.latitude);
  const longitudeDelta = radians(longitude - origin.longitude);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(origin.latitude)) *
      Math.cos(radians(latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;

  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(distanceMeters: number): string {
  return distanceMeters < 1000
    ? `${Math.round(distanceMeters)} m away`
    : `${(distanceMeters / 1000).toFixed(1)} km away`;
}

function getLocation(project: ProjectRow): string {
  return [project.suburb, project.town, project.city, project.country]
    .filter(Boolean)
    .join(", ") || "Location not provided";
}

function getLogoUrl(
  supabase: SupabaseClient<Database>,
  logoPath: string,
): string {
  if (/^https?:\/\//i.test(logoPath)) return logoPath;
  return supabase.storage.from("attachments").getPublicUrl(logoPath).data.publicUrl;
}

function readRpcServices(value: unknown): ServicePreview[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((service): ServicePreview[] => {
    if (!isRecord(service)) return [];
    const id = readString(service.id);
    const name = readString(service.service_name) ?? readString(service.name);
    if (!id || !name) return [];

    const subServices = Array.isArray(service.service_sub)
      ? service.service_sub.flatMap((sub): ServicePreview["subServices"] => {
          if (!isRecord(sub)) return [];
          const subId = readString(sub.id);
          const subName = readString(sub.name);
          return subId && subName
            ? [{ id: subId, name: subName, price: readNumber(sub.price) }]
            : [];
        })
      : [];

    return [{
      id,
      name,
      price: readNumber(service.price),
      peopleInQueue: readNumber(service.people_in_queue) ?? 0,
      peopleServed: readNumber(service.people_served) ?? 0,
      subServices,
    }];
  });
}

function mergeRpcProjects(
  rpcData: unknown,
  location: Coordinates,
  catalog: ProjectListing[],
): ProjectListing[] {
  const projectMap = new Map(catalog.map((project) => [project.id, project]));
  const rpcRows = Array.isArray(rpcData) ? rpcData : [];
  const rpcListings = rpcRows.flatMap((value): ProjectListing[] => {
    if (!isRecord(value)) return [];
    const id = readString(value.id);
    if (!id) return [];

    const project = projectMap.get(id);
    const services = readRpcServices(value.services);
    const selectedServices = services.length ? services : project?.services ?? [];
    const fallbackStats = sumServiceStats(selectedServices);
    const latitude = readNumber(value.latitude) ?? project?.latitude ?? null;
    const longitude = readNumber(value.longitude) ?? project?.longitude ?? null;
    const fallbackDistance =
      latitude !== null && longitude !== null
        ? distanceBetween(location, latitude, longitude)
        : null;
    const distanceKm = readNumber(value.distance_km);

    return [{
      id,
      businessName:
        readString(value.business_name) ?? project?.businessName ?? "Local business",
      businessLogo: project?.businessLogo ?? null,
      category: project?.category ?? "Local business",
      description: project?.description ?? null,
      location: project?.location ?? "Location available",
      distanceMeters:
        readNumber(value.distance_meters) ??
        (distanceKm === null ? fallbackDistance : distanceKm * 1000),
      latitude,
      longitude,
      peopleInQueue:
        readNumber(value.people_in_queue) ?? fallbackStats.waiting,
      peopleServed: readNumber(value.people_served) ?? fallbackStats.served,
      services: selectedServices,
      createdAt: project?.createdAt ?? null,
    }];
  });

  rpcListings.sort(
    (left, right) =>
      (left.distanceMeters ?? Number.POSITIVE_INFINITY) -
      (right.distanceMeters ?? Number.POSITIVE_INFINITY),
  );
  const rpcProjectIds = new Set(
    rpcListings.slice(0, PROJECT_LIMIT).map((project) => project.id),
  );
  return [
    ...rpcListings.slice(0, PROJECT_LIMIT),
    ...orderProjects(catalog, location).filter(
      (project) => !rpcProjectIds.has(project.id),
    ),
  ];
}

function sumServiceStats(services: ServicePreview[]) {
  return services.reduce(
    (total, service) => ({
      waiting: total.waiting + service.peopleInQueue,
      served: total.served + service.peopleServed,
    }),
    { waiting: 0, served: 0 },
  );
}

function createServiceMap(
  services: ServicesRow[],
  queues: QueueRecord[],
  subServices: ServiceSubRow[],
): Map<string, ServicePreview[]> {
  const counts = new Map<string, { waiting: number; served: number }>();
  queues.forEach((queue) => {
    const count = counts.get(queue.service_id) ?? { waiting: 0, served: 0 };
    if (!queue.cancelled && queue.served) count.served += 1;
    if (!queue.cancelled && !queue.served) count.waiting += 1;
    counts.set(queue.service_id, count);
  });

  const subServicesByService = new Map<
    string,
    ServicePreview["subServices"]
  >();
  subServices.forEach((subService) => {
    const options = subServicesByService.get(subService.service_id) ?? [];
    options.push({
      id: subService.id,
      name: subService.name,
      price: subService.price,
    });
    subServicesByService.set(subService.service_id, options);
  });

  const byProject = new Map<string, ServicePreview[]>();
  services.forEach((service) => {
    const count = counts.get(service.id) ?? { waiting: 0, served: 0 };
    const projectServices = byProject.get(service.project_id) ?? [];
    projectServices.push({
      id: service.id,
      name: service.service_name,
      price: service.price,
      peopleInQueue: count.waiting,
      peopleServed: count.served,
      subServices: subServicesByService.get(service.id) ?? [],
    });
    byProject.set(service.project_id, projectServices);
  });
  return byProject;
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
  return (
    <Link
      href={`/home/${encodeURIComponent(project.id)}`}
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
  const [projects, setProjects] = useState<ProjectListing[]>(() =>
    projectCatalogCache ? orderProjects(projectCatalogCache.projects, null) : [],
  );
  const [nearbyProjects, setNearbyProjects] = useState<ProjectListing[] | null>(null);
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All categories");
  const [showLocationDialog, setShowLocationDialog] = useState(false);
  const [loading, setLoading] = useState(() => projectCatalogCache === null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [queueWarning, setQueueWarning] = useState(false);
  const [rpcFallback, setRpcFallback] = useState(false);

  const loadProjects = useCallback(async (location: Coordinates | null) => {
    setLoadError("");
    setQueueWarning(false);
    setRpcFallback(false);

    const cachedCatalog = projectCatalogCache;
    if (cachedCatalog) {
      const cachedProjects = orderProjects(cachedCatalog.projects, location);
      setProjects(cachedProjects);
      setNearbyProjects(location ? cachedProjects : null);
      setLoading(false);

      if (Date.now() - cachedCatalog.cachedAt < PROJECT_CATALOG_CACHE_TTL_MS) {
        if (location) {
          try {
            const { data, error } = await supabase.rpc("get_nearby_projects", {
              p_latitude: location.latitude,
              p_longitude: location.longitude,
              p_radius_meters: RADIUS_METERS,
              p_limit: PROJECT_LIMIT,
            });
            if (error) {
              console.error("Nearby projects RPC error:", error.message);
              setRpcFallback(true);
            } else {
              const orderedProjects = mergeRpcProjects(
                data,
                location,
                cachedCatalog.projects,
              );
              setProjects(orderedProjects);
              setNearbyProjects(orderedProjects);
            }
          } catch (error) {
            console.error("Nearby projects RPC request failed:", error);
            setRpcFallback(true);
          }
        }
        return;
      }
    } else {
      setLoading(true);
    }

    try {
      const projectRows: ProjectRow[] = [];
      const projectPageSize = 1000;
      let projectOffset = 0;

      while (true) {
        const { data: projectData, error: projectError } = await supabase
          .from("project")
          .select(
            "id,business_name,business_logo,category,description,latitude,longitude,country,city,town,village,suburb,created_at,updated_at,working_hours,user_id",
          )
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
          .range(projectOffset, projectOffset + projectPageSize - 1);
        if (projectError) throw projectError;

        const page = (projectData ?? []) as unknown as ProjectRow[];
        projectRows.push(...page);
        if (page.length < projectPageSize) break;
        projectOffset += projectPageSize;
      }

      const projectIds = projectRows.map((project) => project.id);

      if (projectIds.length === 0) {
        projectCatalogCache = { projects: [], cachedAt: Date.now() };
        setProjects([]);
        setNearbyProjects(location ? [] : null);
        return;
      }

      const projectIdBatches: string[][] = [];
      for (let index = 0; index < projectIds.length; index += 100) {
        projectIdBatches.push(projectIds.slice(index, index + 100));
      }

      const [serviceResults, queueResults] = await Promise.all([
        Promise.all(
          projectIdBatches.map((batch) =>
            supabase
              .from("services")
              .select("id,project_id,service_name,category,description,price,image_url,created_at,updated_at")
              .in("project_id", batch)
              .order("created_at", { ascending: false })
              .limit(1000),
          ),
        ),
        Promise.all(
          projectIdBatches.map((batch) =>
            supabase
              .from("service_queues")
              .select("project_id,service_id,served,cancelled")
              .in("project_id", batch)
              .eq("cancelled", false)
              .limit(5000),
          ),
        ),
      ]);

      const serviceError = serviceResults.find((result) => result.error)?.error;
      if (serviceError) throw serviceError;
      const serviceRows = serviceResults.flatMap(
        (result) => (result.data ?? []) as unknown as ServicesRow[],
      );

      const serviceIdBatches: string[][] = [];
      const serviceIds = serviceRows.map((service) => service.id);
      for (let index = 0; index < serviceIds.length; index += 100) {
        serviceIdBatches.push(serviceIds.slice(index, index + 100));
      }

      const subServiceResults = await Promise.all(
        serviceIdBatches.map((batch) =>
          supabase
            .from("service_sub")
            .select("id,service_id,name,description,price,image_url,created_at,updated_at")
            .in("service_id", batch)
            .order("created_at", { ascending: false })
            .limit(1000),
        ),
      );
      const subServiceError = subServiceResults.find(
        (result) => result.error,
      )?.error;
      if (subServiceError) throw subServiceError;
      const subServiceRows = subServiceResults.flatMap(
        (result) => (result.data ?? []) as unknown as ServiceSubRow[],
      );

      const queueError = queueResults.find((result) => result.error)?.error;
      if (queueError) {
        console.error("Could not load business queue counts:", queueError.message);
        setQueueWarning(true);
      }
      const queueRows = queueResults.flatMap(
        (result) => (result.data ?? []) as QueueRecord[],
      );

      const servicesByProject = createServiceMap(
        serviceRows,
        queueRows,
        subServiceRows,
      );
      const catalog = projectRows.map((project) => {
        const services = servicesByProject.get(project.id) ?? [];
        const stats = sumServiceStats(services);
        const distanceMeters =
          location && project.latitude !== null && project.longitude !== null
            ? distanceBetween(location, project.latitude, project.longitude)
            : null;
        return {
          id: project.id,
          businessName: project.business_name,
          businessLogo: project.business_logo
            ? getLogoUrl(supabase, project.business_logo)
            : null,
          category: project.category || "Local business",
          description: project.description,
          location: getLocation(project),
          distanceMeters,
          latitude: project.latitude,
          longitude: project.longitude,
          peopleInQueue: stats.waiting,
          peopleServed: stats.served,
          services,
          createdAt: project.created_at,
        };
      });

      projectCatalogCache = {
        projects: catalog.map((project) => ({
          ...project,
          distanceMeters: null,
        })),
        cachedAt: Date.now(),
      };
      const orderedCatalog = orderProjects(projectCatalogCache.projects, location);
      setProjects(orderedCatalog);
      setNearbyProjects(location ? orderedCatalog : null);

      if (!location) return;

      const { data: rpcData, error: rpcError } = await supabase.rpc(
        "get_nearby_projects",
        {
          p_latitude: location.latitude,
          p_longitude: location.longitude,
          p_radius_meters: RADIUS_METERS,
          p_limit: PROJECT_LIMIT,
        },
      );
      if (rpcError) {
        console.error("Nearby projects RPC error:", rpcError.message);
        setRpcFallback(true);
        return;
      }

      const orderedProjects = mergeRpcProjects(
        rpcData,
        location,
        projectCatalogCache.projects,
      );
      setProjects(orderedProjects);
      setNearbyProjects(orderedProjects);
    } catch (error) {
      console.error("Business discovery loading error:", error);
      setLoadError(
        error instanceof Error
          ? error.message
          : "Businesses could not be loaded. Please try again.",
      );
      if (!projectCatalogCache) {
        setProjects([]);
        setNearbyProjects(null);
      }
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  const requestLocation = useCallback(() => {
    setLocationError("");
    setLocationLoading(true);
    if (!navigator.geolocation) {
      setLocationError(
        "This browser does not support location. You can still browse all businesses.",
      );
      setLocationLoading(false);
      void loadProjects(null);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nextCoordinates = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        setCoordinates(nextCoordinates);
        void loadProjects(nextCoordinates).finally(() => setLocationLoading(false));
      },
      (error) => {
        setLocationError(geolocationMessage(error));
        setCoordinates(null);
        void loadProjects(null).finally(() => setLocationLoading(false));
      },
      { enableHighAccuracy: false, maximumAge: 300_000 },
    );
  }, [loadProjects]);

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
      void loadProjects(null);
      if (preference !== "declined") setShowLocationDialog(true);
    }
  }, [loadProjects, requestLocation]);

  const savePreference = (preference: "granted" | "declined") => {
    try {
      window.localStorage.setItem(LOCATION_PREFERENCE_KEY, preference);
    } catch (error) {
      console.error("Could not save the location preference:", error);
    }
  };

  const filteredProjects = useMemo(
    () => projects.filter((project) => matchesFilters(project, search, category)),
    [projects, search, category],
  );
  const discoveryProjects = useMemo(
    () =>
      (nearbyProjects ?? projects).filter((project) =>
        matchesFilters(project, search, category),
      ),
    [projects, nearbyProjects, search, category],
  );
  const categories = useMemo(
    () => [
      "All categories",
      ...new Set(projects.map((project) => project.category).filter(Boolean)),
    ],
    [projects],
  );
  const recommendedProjects = discoveryProjects.slice(0, 6);
  const suggestedProjects = discoveryProjects.slice(6, 13);
  const remainingProjects = discoveryProjects.slice(13);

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
      className="mx-auto w-full max-w-7xl px-4 pb-32 pt-5 sm:px-6 sm:pt-8 lg:px-8"
    >
 
      <div className="mt-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_230px]">
        <label className="relative block">
          <Search
            size={18}
            aria-hidden="true"
            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search businesses, services or locations"
            aria-label="Search businesses, services or locations"
            className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-[#111C2E] dark:text-white"
          />
        </label>
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          aria-label="Filter by business category"
          className="h-12 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-700 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-200"
        >
          {categories.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>

      {coordinates && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <MapPin size={14} className="text-blue-600 dark:text-blue-400" />
          Up to {PROJECT_LIMIT} nearby businesses are prioritized, followed by the rest from closest to farthest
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
      {rpcFallback && coordinates && (
        <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Distance search is temporarily unavailable. Businesses are sorted by calculated distance instead.
        </p>
      )}
      {queueWarning && (
        <p role="status" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          Queue counts could not be loaded. Business listings are still available.
        </p>
      )}
      {loadError && (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          <p>Businesses could not be loaded: {loadError}</p>
          <button
            type="button"
            onClick={() => void loadProjects(coordinates)}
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
            No businesses to show yet
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Check back soon or try a different search.
          </p>
        </div>
      ) : search || category !== "All categories" ? (
        <ProjectCarousel
          title="Search results"
          description={`${filteredProjects.length} businesses match your filters`}
          projects={filteredProjects.slice(0, PROJECT_LIMIT)}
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
            description="All remaining businesses, ordered from closest to farthest"
            projects={remainingProjects}
          />
        </>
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
