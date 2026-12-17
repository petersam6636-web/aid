"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, MapPin, Store, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { ProjectRow, ServicesRow, ServiceSubRow } from "@/types";

type ProjectDetailsProps = {
  projectId: string;
};

type QueueSummary = {
  service_id: string;
  served: boolean;
  cancelled: boolean;
};

function formatPrice(price: number | null): string {
  if (price === null) return "Ask for price";
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    maximumFractionDigits: 2,
  }).format(price);
}

function getLocation(project: ProjectRow): string {
  return [project.suburb, project.town, project.city, project.country]
    .filter(Boolean)
    .join(", ") || "Location not provided";
}

export function ProjectDetailsSkeleton() {
  return (
    <main
      role="status"
      aria-label="Loading business details"
      aria-busy="true"
      className="mx-auto min-h-screen w-full max-w-5xl space-y-6 px-4 pb-32 pt-6 sm:px-6 lg:px-8"
    >
      <span className="sr-only">Loading business details and services...</span>
      <div className="h-5 w-36 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#111C2E]">
        <div className="h-56 animate-pulse bg-slate-200 dark:bg-slate-800 sm:h-72" />
        <div className="grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-7">
          <div className="space-y-3">
            <div className="h-4 w-full max-w-2xl animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-4 w-2/3 max-w-xl animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-8 w-52 animate-pulse rounded-full bg-blue-100 dark:bg-blue-500/10" />
          </div>
          <div className="h-12 w-full animate-pulse rounded-xl bg-blue-200 dark:bg-blue-500/20 sm:w-44" />
        </div>
      </section>
      <section>
        <div className="h-7 w-32 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
        <div className="mt-2 h-4 w-40 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((card) => (
            <div
              key={card}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#111C2E]"
            >
              <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

export default function ProjectDetails({ projectId }: ProjectDetailsProps) {
  const supabase = useMemo(() => createClient(), []);
  const [project, setProject] = useState<ProjectRow | null>(null);
  const [services, setServices] = useState<ServicesRow[]>([]);
  const [subServices, setSubServices] = useState<ServiceSubRow[]>([]);
  const [queues, setQueues] = useState<QueueSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [queueWarning, setQueueWarning] = useState(false);
  const [error, setError] = useState("");

  const loadProject = useCallback(async () => {
    setLoading(true);
    setError("");
    setQueueWarning(false);

    try {
      const { data: projectData, error: projectError } = await supabase
        .from("project")
        .select(
          "id,user_id,business_name,business_logo,category,description,working_hours,latitude,longitude,country,city,town,village,suburb,created_at,updated_at",
        )
        .eq("id", projectId)
        .maybeSingle();

      if (projectError) throw projectError;
      if (!projectData) {
        setProject(null);
        setServices([]);
        setSubServices([]);
        setQueues([]);
        return;
      }

      const projectRow = projectData as unknown as ProjectRow;
      setProject(projectRow);

      const { data: serviceData, error: serviceError } = await supabase
        .from("services")
        .select("id,project_id,service_name,category,description,price,image_url,created_at,updated_at")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false });
      if (serviceError) throw serviceError;

      const serviceRows = (serviceData ?? []) as unknown as ServicesRow[];
      setServices(serviceRows);
      const serviceIds = serviceRows.map((service) => service.id);
      if (serviceIds.length === 0) {
        setSubServices([]);
        setQueues([]);
        return;
      }

      const [subServiceResult, queueResult] = await Promise.all([
        supabase
          .from("service_sub")
          .select("id,service_id,name,description,price,image_url,created_at,updated_at")
          .in("service_id", serviceIds)
          .order("created_at", { ascending: false }),
        supabase
          .from("service_queues")
          .select("service_id,served,cancelled")
          .in("service_id", serviceIds)
          .eq("cancelled", false)
          .limit(5000),
      ]);
      if (subServiceResult.error) throw subServiceResult.error;
      setSubServices((subServiceResult.data ?? []) as unknown as ServiceSubRow[]);

      if (queueResult.error) {
        console.error("Could not load project queue counts:", queueResult.error.message);
        setQueueWarning(true);
        setQueues([]);
      } else {
        setQueues((queueResult.data ?? []) as QueueSummary[]);
      }
    } catch (loadError) {
      console.error("Project details loading error:", loadError);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "This business could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, supabase]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  const serviceStats = useMemo(() => {
    const stats = new Map<string, { waiting: number; served: number }>();
    queues.forEach((queue) => {
      const current = stats.get(queue.service_id) ?? { waiting: 0, served: 0 };
      if (!queue.cancelled && queue.served) current.served += 1;
      if (!queue.cancelled && !queue.served) current.waiting += 1;
      stats.set(queue.service_id, current);
    });
    return stats;
  }, [queues]);

  if (loading) {
    return <ProjectDetailsSkeleton />;
  }

  if (error || !project) {
    return (
      <main className="mx-auto min-h-[65vh] w-full max-w-3xl px-4 py-10 sm:px-6">
        <Link
          href="/home"
          className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 dark:text-blue-300"
        >
          <ArrowLeft size={17} />
          Back to discovery
        </Link>
        <div
          role={error ? "alert" : "status"}
          className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-[#111C2E]"
        >
          <h1 className="font-bold text-slate-900 dark:text-white">
            {error ? "Business details could not be loaded" : "Business not found"}
          </h1>
          {error && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{error}</p>
          )}
          {error && (
            <button
              type="button"
              onClick={() => void loadProject()}
              className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Try again
            </button>
          )}
        </div>
      </main>
    );
  }

  const logoUrl = project.business_logo
    ? /^https?:\/\//i.test(project.business_logo)
      ? project.business_logo
      : supabase.storage.from("attachments").getPublicUrl(project.business_logo).data.publicUrl
    : null;
  const totalWaiting = [...serviceStats.values()].reduce(
    (total, stats) => total + stats.waiting,
    0,
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-4 pb-32 pt-6 sm:px-6 lg:px-8">
      <Link
        href="/home"
        className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-slate-600 transition hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-300"
      >
        <ArrowLeft size={17} />
        Back to discovery
      </Link>

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#111C2E]">
        <div className="relative flex min-h-56 items-center justify-center bg-blue-50 dark:bg-slate-800 sm:min-h-72">
          {logoUrl ? (
            <Image
              src={logoUrl}
              alt={`${project.business_name} logo`}
              fill
              unoptimized
              sizes="(max-width: 640px) 100vw, 896px"
              className="object-cover"
            />
          ) : (
            <Store size={56} className="text-blue-600 dark:text-blue-300" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/10 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8">
            <p className="text-sm font-semibold text-blue-100">{project.category}</p>
            <h1 className="mt-1 text-2xl font-black text-white sm:text-4xl">
              {project.business_name}
            </h1>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-white/85">
              <MapPin size={15} aria-hidden="true" />
              {getLocation(project)}
            </p>
          </div>
        </div>

        <div className="grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-7">
          <div>
            <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
              {project.description || "Explore the services available at this business."}
            </p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-800 dark:bg-blue-500/10 dark:text-blue-200">
              <Users size={16} aria-hidden="true" />
              {totalWaiting} {totalWaiting === 1 ? "person" : "people"} currently waiting
            </div>
          </div>
          <button
            type="button"
            disabled
            title="Queue joining will be available soon"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white opacity-70"
          >
            Join queue
            <span className="text-xs font-medium text-blue-100">Coming soon</span>
          </button>
        </div>
      </section>

      {queueWarning && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          Queue counts could not be loaded. Service details are still available.
        </p>
      )}

      <section className="mt-8" aria-labelledby="services-heading">
        <h2
          id="services-heading"
          className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl"
        >
          Services
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {services.length} service{services.length === 1 ? "" : "s"} available
        </p>

        {services.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
            This business has not added any services yet.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {services.map((service) => {
              const stats = serviceStats.get(service.id) ?? { waiting: 0, served: 0 };
              const options = subServices.filter(
                (subService) => subService.service_id === service.id,
              );
              return (
                <article
                  key={service.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#111C2E]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {service.service_name}
                      </p>
                      <p className="mt-1 text-xs font-medium uppercase tracking-wide text-blue-700 dark:text-blue-300">
                        {service.category}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-slate-900 dark:text-white">
                      {formatPrice(service.price)}
                    </span>
                  </div>
                  {service.description && (
                    <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
                      {service.description}
                    </p>
                  )}
                  <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Users size={14} className="text-blue-600 dark:text-blue-400" />
                    {stats.waiting} waiting · {stats.served} served
                  </div>
                  {options.length > 0 && (
                    <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-700">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Options
                      </p>
                      <ul className="mt-2 space-y-2">
                        {options.map((option) => (
                          <li
                            key={option.id}
                            className="flex items-center justify-between gap-3 text-sm"
                          >
                            <span className="text-slate-600 dark:text-slate-300">
                              {option.name}
                            </span>
                            <span className="shrink-0 font-semibold text-slate-800 dark:text-slate-100">
                              {formatPrice(option.price)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
