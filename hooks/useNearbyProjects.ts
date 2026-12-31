"use client";

import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { createClient } from "@/lib/supabase/client";
import {
  enrichProjectsWithDistances,
  isValidCoordinates,
  sortByDistance,
} from "@/lib/geo";
import type {
  Json,
  NearbyProject,
  NearbyService,
  NearbyServiceSub,
} from "@/types";

export const NEARBY_PROJECTS_PAGE_SIZE = 5;
export const DEFAULT_NEARBY_RADIUS = 25_000;

type UseNearbyProjectsOptions = {
  latitude: number | null;
  longitude: number | null;
  userId: string | null;
  radiusMeters?: number;
  enabled?: boolean;
};

type QueueRow = {
  project_id: string;
  service_id: string;
  user_id: string | null;
  served: boolean;
  cancelled: boolean;
};

type FetchedPage = {
  projects: NearbyProject[];
  count: number;
  queueWarning: boolean;
};

function isJsonRecord(
  value: Json,
): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: Json | undefined): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function readNullableString(value: Json | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function readNumber(value: Json | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readServiceSub(value: Json, serviceId: string): NearbyServiceSub | null {
  if (!isJsonRecord(value)) return null;
  const id = readString(value.id);
  const name = readString(value.name);
  if (!id || !name) return null;

  return {
    id,
    service_id: readString(value.service_id) ?? serviceId,
    name,
    description: readNullableString(value.description),
    price: readNumber(value.price),
    image_url: readNullableString(value.image_url),
    created_at: readNullableString(value.created_at),
    updated_at: readNullableString(value.updated_at),
  };
}

function readService(value: Json, projectId: string): NearbyService | null {
  if (!isJsonRecord(value)) return null;
  const id = readString(value.id);
  const serviceName =
    readString(value.service_name) ?? readString(value.name);
  if (!id || !serviceName) return null;

  const subServices = Array.isArray(value.service_sub)
    ? value.service_sub.flatMap((subService) => {
        const parsed = readServiceSub(subService, id);
        return parsed ? [parsed] : [];
      })
    : [];

  return {
    id,
    project_id: readString(value.project_id) ?? projectId,
    service_name: serviceName,
    category: readString(value.category) ?? "Service",
    description: readNullableString(value.description),
    price: readNumber(value.price),
    image_url: readNullableString(value.image_url),
    created_at: readNullableString(value.created_at),
    updated_at: readNullableString(value.updated_at),
    people_in_queue: readNumber(value.people_in_queue) ?? 0,
    people_served: readNumber(value.people_served) ?? 0,
    service_sub: subServices,
  };
}

function readNearbyProject(value: Json): NearbyProject | null {
  if (!isJsonRecord(value)) return null;
  const id = readString(value.id);
  const businessName = readString(value.business_name);
  if (!id || !businessName) return null;

  const services = Array.isArray(value.services)
    ? value.services.flatMap((service) => {
        const parsed = readService(service, id);
        return parsed ? [parsed] : [];
      })
    : [];

  return {
    id,
    user_id: readNullableString(value.user_id),
    business_name: businessName,
    business_logo: readNullableString(value.business_logo),
    category: readString(value.category) ?? "Local business",
    description: readNullableString(value.description),
    working_hours: value.working_hours ?? null,
    latitude: readNumber(value.latitude),
    longitude: readNumber(value.longitude),
    country: readNullableString(value.country),
    city: readNullableString(value.city),
    town: readNullableString(value.town),
    village: readNullableString(value.village),
    suburb: readNullableString(value.suburb),
    created_at: readNullableString(value.created_at),
    updated_at: readNullableString(value.updated_at),
    distance_meters: readNumber(value.distance_meters),
    distance_km: readNumber(value.distance_km),
    people_in_queue: readNumber(value.people_in_queue) ?? 0,
    people_served: readNumber(value.people_served) ?? 0,
    people_saved: readNumber(value.people_saved) ?? 0,
    services,
  };
}

function parseNearbyProjects(data: Json): NearbyProject[] {
  if (!Array.isArray(data)) {
    throw new Error("Nearby businesses response was not a list.");
  }

  return data.map((value, index) => {
    const project = readNearbyProject(value);
    if (!project) {
      throw new Error(`Nearby business result ${index + 1} was invalid.`);
    }
    return project;
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return "Businesses could not be loaded. Please try again.";
}

export function useNearbyProjects({
  latitude,
  longitude,
  userId,
  radiusMeters = DEFAULT_NEARBY_RADIUS,
  enabled = true,
}: UseNearbyProjectsOptions) {
  const supabase = useMemo(() => createClient(), []);
  const [projects, setProjects] = useState<NearbyProject[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queueWarning, setQueueWarning] = useState(false);
  const [nearbyWarning, setNearbyWarning] = useState<string | null>(null);
  const [nextOffset, setNextOffset] = useState(0);

  const requestVersionRef = useRef(0);
  const nearbySyncVersionRef = useRef(0);
  const distanceJobRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextOffsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const userIdRef = useRef<string | null>(userId);
  const latestCoordsRef = useRef<{ latitude: number | null; longitude: number | null }>({
    latitude,
    longitude,
  });

  const coordinatesProvided = latitude !== null || longitude !== null;
  const coordinatesValid = isValidCoordinates(latitude, longitude);
  const locationReady = enabled && coordinatesValid;

  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    latestCoordsRef.current = { latitude, longitude };
  }, [latitude, longitude]);

  useEffect(() => {
    return () => {
      if (distanceJobRef.current !== null) {
        clearTimeout(distanceJobRef.current);
      }
    };
  }, []);

  const scheduleBackgroundDistancePass = useCallback(
    (userLat: number, userLng: number) => {
      if (distanceJobRef.current !== null) {
        clearTimeout(distanceJobRef.current);
      }
      // Run asynchronously after paint so distance math never blocks UI loading
      // or scrolling interactions.
      distanceJobRef.current = setTimeout(() => {
        distanceJobRef.current = null;
        startTransition(() => {
          setProjects((previous) => {
            const { projects: enriched, changed } = enrichProjectsWithDistances(
              previous,
              userLat,
              userLng,
            );
            return changed ? enriched : previous;
          });
        });
      }, 0);
    },
    [],
  );

  const fetchFallbackPage = useCallback(
    async (offset: number): Promise<FetchedPage> => {
      const { data: projectData, error: projectError } = await supabase
        .from("project")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(offset, offset + NEARBY_PROJECTS_PAGE_SIZE - 1);
      if (projectError) throw projectError;

      const projectRows = projectData ?? [];
      if (projectRows.length === 0) {
        return { projects: [], count: 0, queueWarning: false };
      }

      const projectIds = projectRows.map((project) => project.id);
      const [serviceResult, queueResult] = await Promise.all([
        supabase
          .from("services")
          .select("*")
          .in("project_id", projectIds)
          .order("created_at", { ascending: false }),
        supabase
          .from("service_queues")
          .select("project_id,service_id,user_id,served,cancelled")
          .in("project_id", projectIds)
          .eq("cancelled", false)
          .limit(5000),
      ]);
      if (serviceResult.error) throw serviceResult.error;

      let queueWarning = false;
      if (queueResult.error) {
        console.error("Could not load business queue counts:", queueResult.error);
        queueWarning = true;
      }

      const serviceRows = serviceResult.data ?? [];
      const serviceIds = serviceRows.map((service) => service.id);
      const subServiceResult =
        serviceIds.length > 0
          ? await supabase
              .from("service_sub")
              .select("*")
              .in("service_id", serviceIds)
              .order("created_at", { ascending: false })
          : { data: [], error: null };
      if (subServiceResult.error) throw subServiceResult.error;

      const queueRows = (queueResult.data ?? []) as QueueRow[];
      const queuesByService = new Map<
        string,
        { waiting: number; served: number }
      >();
      queueRows.forEach((queue) => {
        const stats = queuesByService.get(queue.service_id) ?? {
          waiting: 0,
          served: 0,
        };
        if (!queue.cancelled && queue.served) stats.served += 1;
        if (!queue.cancelled && !queue.served) {
          stats.waiting += 1;
        }
        queuesByService.set(queue.service_id, stats);
      });

      const subServicesByService = new Map<string, NearbyServiceSub[]>();
      (subServiceResult.data ?? []).forEach((subService) => {
        const items = subServicesByService.get(subService.service_id) ?? [];
        items.push({
          id: subService.id,
          service_id: subService.service_id,
          name: subService.name,
          description: subService.description,
          price: subService.price,
          image_url: subService.image_url,
          created_at: subService.created_at,
          updated_at: subService.updated_at,
        });
        subServicesByService.set(subService.service_id, items);
      });

      const servicesByProject = new Map<string, NearbyService[]>();
      serviceRows.forEach((service) => {
        const stats = queuesByService.get(service.id) ?? {
          waiting: 0,
          served: 0,
        };
        const items = servicesByProject.get(service.project_id) ?? [];
        items.push({
          id: service.id,
          project_id: service.project_id,
          service_name: service.service_name,
          category: service.category,
          description: service.description,
          price: service.price,
          image_url: service.image_url,
          created_at: service.created_at,
          updated_at: service.updated_at,
          people_in_queue: stats.waiting,
          people_served: stats.served,
          service_sub: subServicesByService.get(service.id) ?? [],
        });
        servicesByProject.set(service.project_id, items);
      });

      const projects = projectRows.map((project) => {
        const services = servicesByProject.get(project.id) ?? [];
        const stats = services.reduce(
          (totals, service) => ({
            waiting: totals.waiting + service.people_in_queue,
            served: totals.served + service.people_served,
          }),
          { waiting: 0, served: 0 },
        );

        return {
          id: project.id,
          user_id: project.user_id,
          business_name: project.business_name,
          business_logo: project.business_logo,
          category: project.category || "Local business",
          description: project.description,
          working_hours: project.working_hours,
          latitude: project.latitude,
          longitude: project.longitude,
          country: project.country,
          city: project.city,
          town: project.town,
          village: project.village,
          suburb: project.suburb,
          created_at: project.created_at,
          updated_at: project.updated_at,
          distance_meters: null,
          distance_km: null,
          people_in_queue: stats.waiting,
          people_served: stats.served,
          people_saved: 0,
          services,
        };
      });

      return {
        projects,
        count: projectRows.length,
        queueWarning,
      };
    },
    [supabase],
  );

  const reconcileQueueCounts = useCallback(
    async (projectList: NearbyProject[]): Promise<{
      projects: NearbyProject[];
      queueWarning: boolean;
    }> => {
      const pageProjectIds = [...new Set(projectList.map((project) => project.id))];
      if (pageProjectIds.length === 0) {
        return { projects: projectList, queueWarning: false };
      }

      const { data: queueRows, error: queueError } = await supabase
        .from("service_queues")
        .select("project_id,service_id,user_id,served,cancelled")
        .in("project_id", pageProjectIds)
        .eq("cancelled", false)
        .limit(5000);

      if (queueError) {
        console.error("Could not reconcile business queue counts:", queueError);
        return { projects: projectList, queueWarning: true };
      }

      const statsByService = new Map<
        string,
        { waiting: number; served: number }
      >();
      ((queueRows ?? []) as QueueRow[]).forEach((queue) => {
        const stats = statsByService.get(queue.service_id) ?? {
          waiting: 0,
          served: 0,
        };
        if (queue.served) {
          stats.served += 1;
        } else if (queue.user_id !== userIdRef.current) {
          stats.waiting += 1;
        }
        statsByService.set(queue.service_id, stats);
      });

      const updated = projectList.map((project) => {
        const services = project.services.map((service) => {
          const stats = statsByService.get(service.id) ?? {
            waiting: 0,
            served: 0,
          };
          return {
            ...service,
            people_in_queue: stats.waiting,
            people_served: stats.served,
          };
        });
        return {
          ...project,
          services,
          people_in_queue: services.reduce(
            (total, service) => total + service.people_in_queue,
            0,
          ),
          people_served: services.reduce(
            (total, service) => total + service.people_served,
            0,
          ),
        };
      });

      return { projects: updated, queueWarning: false };
    },
    [supabase],
  );

  const syncNearbyRpcInBackground = useCallback(
    async (
      offset: number,
      userLat: number,
      userLng: number,
      syncVersion: number,
    ): Promise<NearbyProject[] | null> => {
      try {
        const { data, error: rpcError } = await supabase.rpc(
          "get_nearby_projects",
          {
            p_latitude: userLat,
            p_longitude: userLng,
            p_radius_meters: radiusMeters,
            p_limit: NEARBY_PROJECTS_PAGE_SIZE,
            p_offset: offset,
          },
        );
        if (rpcError) throw rpcError;
        if (syncVersion !== nearbySyncVersionRef.current) return null;

        // 1. Immediately paint the closest businesses returned by the server
        // without blocking on client-side distance math or queue reconciliation.
        const rpcProjects = parseNearbyProjects(data);
        setNearbyWarning(null);

        startTransition(() => {
          setProjects((previous) => {
            const byId = new Map(previous.map((project) => [project.id, project]));
            rpcProjects.forEach((project) => {
              const existing = byId.get(project.id);
              byId.set(
                project.id,
                existing
                  ? {
                      ...existing,
                      ...project,
                      distance_meters:
                        project.distance_meters ?? existing.distance_meters,
                      distance_km: project.distance_km ?? existing.distance_km,
                    }
                  : project,
              );
            });
            return sortByDistance(
              [...byId.values()],
              (project) => project.distance_meters,
            );
          });
        });

        // 2. Refine every distance consistently in the background.
        scheduleBackgroundDistancePass(userLat, userLng);

        // 3. Reconcile exact queue counts in the background when ready.
        if (rpcProjects.length > 0 && userIdRef.current) {
          void reconcileQueueCounts(rpcProjects).then((reconciled) => {
            if (syncVersion !== nearbySyncVersionRef.current) return;
            if (reconciled.queueWarning) setQueueWarning(true);
            const reconciledById = new Map(
              reconciled.projects.map((project) => [project.id, project]),
            );
            startTransition(() => {
              setProjects((previous) =>
                previous.map((project) => {
                  const updated = reconciledById.get(project.id);
                  if (!updated) return project;
                  return {
                    ...project,
                    services: updated.services,
                    people_in_queue: updated.people_in_queue,
                    people_served: updated.people_served,
                  };
                }),
              );
            });
          });
        }

        return rpcProjects;
      } catch (rpcErr) {
        if (syncVersion !== nearbySyncVersionRef.current) return null;
        console.error("Could not load nearby business ordering:", rpcErr);
        setNearbyWarning(getErrorMessage(rpcErr));
        // Even if the RPC fails, keep client-side distances up to date.
        scheduleBackgroundDistancePass(userLat, userLng);
        return null;
      }
    },
    [
      radiusMeters,
      reconcileQueueCounts,
      scheduleBackgroundDistancePass,
      supabase,
    ],
  );

  const requestPage = useCallback(
    async (
      offset: number,
      requestVersion: number,
      append: boolean,
    ): Promise<void> => {
      const latest = latestCoordsRef.current;
      const hasValidCoords = isValidCoordinates(latest.latitude, latest.longitude);

      // When coordinates are already available, fetch the closest businesses
      // via RPC in parallel with the fallback directory so closest businesses
      // paint FIRST while distance math & queue updates run in the background.
      const rpcPromise = hasValidCoords
        ? syncNearbyRpcInBackground(
            offset,
            latest.latitude as number,
            latest.longitude as number,
            nearbySyncVersionRef.current,
          ).then((rpcProjects) => {
            if (
              requestVersion === requestVersionRef.current &&
              rpcProjects &&
              rpcProjects.length > 0 &&
              !append
            ) {
              // Hide initial skeleton as soon as closest businesses arrive.
              setLoading(false);
            }
            return rpcProjects;
          })
        : Promise.resolve(null);

      const directoryPage = await fetchFallbackPage(offset);
      if (requestVersion !== requestVersionRef.current) return;

      setProjects((previous) => {
        const byId = new Map(previous.map((project) => [project.id, project]));
        if (append) {
          directoryPage.projects.forEach((project) => {
            if (!byId.has(project.id)) {
              byId.set(project.id, project);
            }
          });
          const merged = [...byId.values()];
          return hasValidCoords
            ? sortByDistance(merged, (project) => project.distance_meters)
            : merged;
        }
        // On initial load, preserve any closest RPC results that arrived first.
        directoryPage.projects.forEach((project) => {
          if (!byId.has(project.id)) {
            byId.set(project.id, project);
          }
        });
        const merged = [...byId.values()];
        return hasValidCoords
          ? sortByDistance(merged, (project) => project.distance_meters)
          : merged;
      });

      const next = offset + directoryPage.count;
      const moreAvailable = directoryPage.count === NEARBY_PROJECTS_PAGE_SIZE;
      nextOffsetRef.current = next;
      hasMoreRef.current = moreAvailable;
      setNextOffset(next);
      setHasMore(moreAvailable);
      if (directoryPage.queueWarning) setQueueWarning(true);

      // Run accurate distance calculation independently in the background.
      if (hasValidCoords) {
        scheduleBackgroundDistancePass(
          latest.latitude as number,
          latest.longitude as number,
        );
      }

      // Reconcile exact customer-excluded queue counts in the background.
      if (directoryPage.projects.length > 0 && userIdRef.current) {
        void reconcileQueueCounts(directoryPage.projects).then((reconciled) => {
          if (requestVersion !== requestVersionRef.current) return;
          if (reconciled.queueWarning) setQueueWarning(true);
          const reconciledById = new Map(
            reconciled.projects.map((project) => [project.id, project]),
          );
          startTransition(() => {
            setProjects((previous) =>
              previous.map((project) => {
                const updated = reconciledById.get(project.id);
                if (!updated) return project;
                return {
                  ...project,
                  services: updated.services,
                  people_in_queue: updated.people_in_queue,
                  people_served: updated.people_served,
                };
              }),
            );
          });
        });
      }

      await rpcPromise;
    },
    [
      fetchFallbackPage,
      reconcileQueueCounts,
      scheduleBackgroundDistancePass,
      syncNearbyRpcInBackground,
    ],
  );

  const reset = useCallback(() => {
    nextOffsetRef.current = 0;
    hasMoreRef.current = false;
    loadingMoreRef.current = false;
    nearbySyncVersionRef.current += 1;
    if (distanceJobRef.current !== null) {
      clearTimeout(distanceJobRef.current);
      distanceJobRef.current = null;
    }
    setNextOffset(0);
    setProjects([]);
    setHasMore(false);
    setLoadingMore(false);
    setQueueWarning(false);
    setNearbyWarning(null);
    setError(null);
  }, []);

  // Load initial business directory immediately on mount (never gated on GPS).
  useEffect(() => {
    const requestVersion = ++requestVersionRef.current;
    reset();

    if (!enabled) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void requestPage(0, requestVersion, false)
      .catch((requestError: unknown) => {
        if (requestVersion === requestVersionRef.current) {
          console.error("Business discovery request failed:", requestError);
          setError(getErrorMessage(requestError));
        }
      })
      .finally(() => {
        if (requestVersion === requestVersionRef.current) {
          setLoading(false);
        }
      });

    return () => {
      if (requestVersionRef.current === requestVersion) {
        requestVersionRef.current += 1;
      }
    };
  }, [enabled, requestPage, reset]);

  // When coordinates arrive or change later, keep all already-loaded projects
  // visible and run distance calculation + nearby RPC in the background.
  useEffect(() => {
    if (!enabled || !locationReady || latitude === null || longitude === null) {
      return;
    }

    const syncVersion = ++nearbySyncVersionRef.current;
    scheduleBackgroundDistancePass(latitude, longitude);
    void syncNearbyRpcInBackground(0, latitude, longitude, syncVersion);

    return () => {
      if (nearbySyncVersionRef.current === syncVersion) {
        nearbySyncVersionRef.current += 1;
      }
    };
  }, [
    enabled,
    latitude,
    locationReady,
    longitude,
    radiusMeters,
    scheduleBackgroundDistancePass,
    syncNearbyRpcInBackground,
  ]);

  const loadMore = useCallback(async () => {
    if (!enabled || !hasMoreRef.current || loadingMoreRef.current) return;

    const requestVersion = requestVersionRef.current;
    const offset = nextOffsetRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError(null);

    try {
      await requestPage(offset, requestVersion, true);
    } catch (requestError) {
      if (requestVersion === requestVersionRef.current) {
        console.error("Could not load more businesses:", requestError);
        setError(getErrorMessage(requestError));
      }
    } finally {
      if (requestVersion === requestVersionRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [enabled, requestPage]);

  const refresh = useCallback(async () => {
    const requestVersion = ++requestVersionRef.current;
    reset();

    if (!enabled) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      await requestPage(0, requestVersion, false);
    } catch (requestError) {
      if (requestVersion === requestVersionRef.current) {
        console.error("Could not refresh businesses:", requestError);
        setError(getErrorMessage(requestError));
      }
    } finally {
      if (requestVersion === requestVersionRef.current) {
        setLoading(false);
      }
    }
  }, [enabled, requestPage, reset]);

  const effectiveNearbyWarning =
    enabled && coordinatesProvided && !coordinatesValid
      ? "A valid latitude and longitude are required for nearby search."
      : nearbyWarning;

  return {
    projects,
    loading,
    loadingMore,
    hasMore,
    error,
    queueWarning,
    nearbyWarning: effectiveNearbyWarning,
    loadMore,
    refresh,
    pageSize: NEARBY_PROJECTS_PAGE_SIZE,
    nextOffset,
  };
}
