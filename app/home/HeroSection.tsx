
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Layers3,
  MapPin,
  Sparkles,
  Store,
  Tag,
} from "lucide-react";
import type { Database } from "@/types";
import { useApp } from "@/lib/useApp";

type HeroSectionProps = {
  supabase: SupabaseClient<Database>;
};

type BusinessInfo = {
  id: string;
  business_name: string;
  business_logo: string;
  category: string;
  description: string | null;
  country: string | null;
  city: string | null;
  town: string | null;
  village: string | null;
  suburb: string | null;
};

type ServiceRecord = {
  id: string;
  project_id: string;
  service_name: string;
  category: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  created_at: string | null;
  project: BusinessInfo | BusinessInfo[] | null;
};

type SubService = {
  id: string;
  service_id: string;
  name: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  created_at: string | null;
};

type HeroService = {
  id: string;
  projectId: string;
  name: string;
  category: string;
  description: string;
  price: number | null;
  imageUrl: string | null;
  businessLogo: string | null;
  business: BusinessInfo;
  subServices: SubService[];
  popularity: number;
};

type HeroSlide = {
  id: string;
  projectId: string | null;
  title: string;
  description: string;
  category: string;
  imageUrl: string | null;
  price: number | null;
  businessName: string;
  businessLogo: string | null;
  location: string;
  subServices: SubService[];
  isFallback?: boolean;
};

const FALLBACK_SLIDES: HeroSlide[] = [
  {
    id: "fallback-1",
    projectId: null,
    title: "Everything you need, in one place.",
    description:
      "Discover businesses and services around you. Find the right people for the things that matter.",
    category: "WELCOME TO BUZAID",
    imageUrl: null,
    price: null,
    businessName: "Discover Buzaid",
    businessLogo: null,
    location: "Explore local services",
    subServices: [],
    isFallback: true,
  },
  {
    id: "fallback-2",
    projectId: null,
    title: "Find services that make life easier.",
    description:
      "Explore different services, compare available options and connect with businesses effortlessly.",
    category: "DISCOVER MORE",
    imageUrl: null,
    price: null,
    businessName: "Your marketplace",
    businessLogo: null,
    location: "Services around you",
    subServices: [],
    isFallback: true,
  },
  {
    id: "fallback-3",
    projectId: null,
    title: "Your next great service starts here.",
    description:
      "Discover local businesses and enjoy a simpler way to access the services you need.",
    category: "SIMPLE. SMART. CONVENIENT.",
    imageUrl: null,
    price: null,
    businessName: "Buzaid Marketplace",
    businessLogo: null,
    location: "Made for everyday life",
    subServices: [],
    isFallback: true,
  },
];

const SLIDE_INTERVAL = 6500;

function getBusiness(
  project: BusinessInfo | BusinessInfo[] | null
): BusinessInfo | null {
  if (Array.isArray(project)) return project[0] ?? null;
  return project;
}

function formatPrice(price: number | null): string {
  if (price === null || price === undefined) return "Ask for price";

  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    maximumFractionDigits: 2,
  }).format(price);
}

function getLocation(business: BusinessInfo): string {
  return (
    [business.suburb, business.village, business.town, business.city]
      .find((place) => place?.trim())
      ?.trim() || "Location available on request"
  );
}

function getStorageImageUrl(
  supabase: SupabaseClient<Database>,
  imagePath: string | null,
): string | null {
  if (!imagePath) return null;
  if (/^https?:\/\//i.test(imagePath)) return imagePath;

  return supabase.storage.from("attachments").getPublicUrl(imagePath).data
    .publicUrl;
}

function createSlides(services: HeroService[]): HeroSlide[] {
  return services.map((service) => ({
    id: service.id,
    projectId: service.projectId,
    title: service.name,
    description:
      service.description ||
      `Explore ${service.name} from ${service.business.business_name}.`,
    category: service.category || "POPULAR SERVICE",
    imageUrl:
      service.imageUrl ||
      service.subServices.find((sub) => sub.image_url)?.image_url ||
      null,
    price: service.price,
    businessName: service.business.business_name,
    businessLogo: service.businessLogo,
    location: getLocation(service.business),
    subServices: service.subServices,
  }));
}

export default function HeroSection({ supabase }: HeroSectionProps) {
  const router = useRouter();
  const { userId, authReady } = useApp();
  const [slides, setSlides] = useState<HeroSlide[]>(FALLBACK_SLIDES);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);

  const loadServices = useCallback(async () => {
    try {
      setLoading(true);

      // Get businesses and their services.
      const { data: serviceData, error: serviceError } = await supabase
        .from("services")
        .select(`
          id,
          project_id,
          service_name,
          category,
          description,
          price,
          image_url,
          created_at,
          project:project!services_project_id_fkey (
            id,
            business_name,
            business_logo,
            category,
            description,
            country,
            city,
            town,
            village,
            suburb
          )
        `)
        .order("created_at", { ascending: false })
        .limit(40);

      if (serviceError) throw serviceError;

      const records = (serviceData ?? []) as unknown as ServiceRecord[];

      const availableServices = records
        .map((service) => ({
          service,
          business: getBusiness(service.project),
        }))
        .filter(
          (
            item
          ): item is {
            service: ServiceRecord;
            business: BusinessInfo;
          } =>
            Boolean(item.business) &&
            Boolean(item.service.service_name?.trim())
        );

      if (availableServices.length === 0) {
        setSlides(FALLBACK_SLIDES);
        setActiveIndex(0);
        return;
      }

      const serviceIds = availableServices.map(
        (item) => item.service.id
      );

      const thirtyDaysAgo = new Date(
        Date.now() - 30 * 24 * 60 * 60 * 1000
      ).toISOString();

      // Popularity is based on non-cancelled queue requests
      // during the last 30 days.
      const [queueResult, subServiceResult] = await Promise.all([
        supabase
          .from("service_queues")
          .select("service_id")
          .in("service_id", serviceIds)
          .eq("cancelled", false)
          .gte("created_at", thirtyDaysAgo)
          .limit(5000),

        supabase
          .from("service_sub")
          .select(`
            id,
            service_id,
            name,
            description,
            price,
            image_url,
            created_at
          `)
          .in("service_id", serviceIds)
          .order("created_at", { ascending: false })
          .limit(150),
      ]);

      if (queueResult.error) throw queueResult.error;
      if (subServiceResult.error) throw subServiceResult.error;

      // Count requests per service.
      const popularityMap: Record<string, number> = {};

      (queueResult.data ?? []).forEach((queue: { service_id: string }) => {
        popularityMap[queue.service_id] =
          (popularityMap[queue.service_id] || 0) + 1;
      });

      // Group subservices under their parent service.
      const subServiceMap: Record<string, SubService[]> = {};

      ((subServiceResult.data ?? []) as SubService[]).forEach((sub) => {
        if (!subServiceMap[sub.service_id]) {
          subServiceMap[sub.service_id] = [];
        }

        subServiceMap[sub.service_id].push(sub);
      });

      const rankedServices: HeroService[] = availableServices
        .map(({ service, business }) => ({
          id: service.id,
          projectId: service.project_id,
          name: service.service_name,
          category: service.category,
          description: service.description || "",
          price: service.price,
          imageUrl: getStorageImageUrl(supabase, service.image_url),
          businessLogo: getStorageImageUrl(
            supabase,
            business.business_logo,
          ),
          business,
          subServices: (subServiceMap[service.id] || []).map((sub) => ({
            ...sub,
            image_url: getStorageImageUrl(supabase, sub.image_url),
          })),
          popularity: popularityMap[service.id] || 0,
        }))
        .sort((a, b) => {
          // First prioritize popular services.
          if (b.popularity !== a.popularity) {
            return b.popularity - a.popularity;
          }

          // Then prioritize services with images.
          if (Boolean(a.imageUrl) !== Boolean(b.imageUrl)) {
            return a.imageUrl ? -1 : 1;
          }

          return 0;
        })
        .slice(0, 10);

      const newSlides = createSlides(rankedServices);

      setSlides(
        newSlides.length > 0 ? newSlides : FALLBACK_SLIDES
      );
      setActiveIndex(0);
    } catch (error) {
      console.error("HeroSection loading error:", error);
      setSlides(FALLBACK_SLIDES);
      setActiveIndex(0);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  // Automatically switch slides.
  useEffect(() => {
    if (paused || slides.length <= 1) return;

    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % slides.length);
    }, SLIDE_INTERVAL);

    return () => window.clearInterval(timer);
  }, [paused, slides.length]);

  const currentSlide = slides[activeIndex] ?? FALLBACK_SLIDES[0];

  const handleExplore = () => {
    if (currentSlide.projectId) {
      const projectPath = `/home/${encodeURIComponent(currentSlide.projectId)}`;
      if (authReady && !userId) {
        router.push(`/register?next=${encodeURIComponent(projectPath)}`);
      } else {
        router.push(projectPath);
      }
      return;
    }

    document.getElementById("nearby-projects")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  const subServices = useMemo(
    () => currentSlide.subServices.slice(0, 2),
    [currentSlide]
  );

  const goPrev = () => {
    setActiveIndex((current) => (current - 1 + slides.length) % slides.length);
  };

  const goNext = () => {
    setActiveIndex((current) => (current + 1) % slides.length);
  };

  return (
    <section className="mx-auto w-full max-w-6xl px-4 pb-2 pt-4 sm:px-6 sm:pt-6 lg:px-8">
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="group relative isolate h-[380px] overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm transition-colors dark:border-[#253247] dark:bg-[#0B1220] dark:shadow-[0_24px_60px_-24px_rgba(0,0,0,0.6)] sm:h-[400px] lg:h-[410px]"
      >
        {/* Background image */}
        {currentSlide.imageUrl ? (
          <div
            key={currentSlide.id}
            className="absolute inset-0 bg-cover bg-center transition-all duration-700"
            style={{
              backgroundImage: `url("${currentSlide.imageUrl}")`,
            }}
          />
        ) : (
          <div className="absolute inset-0 overflow-hidden bg-gradient-to-br from-white via-[#F8FAFC] to-blue-50/80 dark:from-[#0B1220] dark:via-[#0F1B30] dark:to-[#111C2E]">
            <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-blue-500/12 blur-3xl dark:bg-blue-600/20" />
            <div className="absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-sky-400/10 blur-3xl dark:bg-blue-500/12" />
          </div>
        )}

        {/* High-contrast directional scrim for both image and fallback states */}
        <div
          className={
            currentSlide.imageUrl
              ? "absolute inset-0 bg-gradient-to-r from-white/95 via-white/85 to-white/40 dark:from-[#0B1220]/95 dark:via-[#0B1220]/82 dark:to-[#0B1220]/45"
              : "absolute inset-0 bg-gradient-to-r from-white/60 via-transparent to-transparent dark:from-[#0B1220]/50 dark:via-transparent dark:to-transparent"
          }
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-white/90 to-transparent dark:from-[#0B1220]/90 dark:to-transparent" />

        {/* Subtle geometric accent */}
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full border border-blue-600/10 dark:border-blue-400/10" />

        {/* Content wrapper strictly bounded inside hero height */}
        <div className="relative z-10 flex h-full flex-col justify-between p-5 sm:p-7 lg:p-8">
          {/* Top bar */}
          <div className="flex shrink-0 items-center justify-between gap-3">
            <div className="inline-flex max-w-[70%] items-center gap-1.5 rounded-full border border-blue-200/80 bg-blue-50/90 px-3 py-1 text-blue-700 backdrop-blur-sm dark:border-blue-500/25 dark:bg-blue-500/10 dark:text-blue-300">
              <Sparkles size={13} className="shrink-0" aria-hidden="true" />
              <span className="truncate text-[11px] font-semibold uppercase tracking-wider">
                {currentSlide.category}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {loading && (
                <span className="hidden items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:inline-flex">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500" />
                  Updating
                </span>
              )}
              {slides.length > 1 && (
                <div className="flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/85 p-1 backdrop-blur-sm dark:border-[#253247] dark:bg-[#111C2E]/85">
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Previous slide"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#172A46] dark:hover:text-white"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span className="min-w-[40px] text-center text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                    {String(activeIndex + 1).padStart(2, "0")}/{String(slides.length).padStart(2, "0")}
                  </span>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Next slide"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#172A46] dark:hover:text-white"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Main grid content */}
          <div
            key={currentSlide.id + "-content"}
            className="hero-enter my-auto grid min-h-0 items-center gap-6 py-3 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8"
          >
            {/* Left column */}
            <div className="min-w-0">
              <h1 className="line-clamp-2 text-2xl font-bold leading-[1.12] tracking-tight text-slate-900 dark:text-white sm:text-4xl lg:text-[40px]">
                {currentSlide.title}
              </h1>

              <p className="mt-3 line-clamp-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-[15px]">
                {currentSlide.description}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-[13px]">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <MapPin size={14} className="shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <span className="truncate">{currentSlide.location}</span>
                </span>

                {!currentSlide.isFallback && (
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                    <Tag size={14} className="shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                    <span>{formatPrice(currentSlide.price)}</span>
                  </span>
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleExplore}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1220]"
                >
                  {currentSlide.isFallback ? "Explore services" : "Explore service"}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </button>

                <span className="inline-flex items-center gap-1.5 truncate text-xs font-medium text-slate-600 dark:text-slate-300 lg:hidden">
                  <Store size={14} className="shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <span className="truncate">{currentSlide.businessName}</span>
                </span>
              </div>
            </div>

            {/* Right business spotlight card (desktop only, compact & bounded) */}
            <div className="hidden lg:block">
              <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-4 shadow-lg shadow-slate-900/5 backdrop-blur-md dark:border-[#253247] dark:bg-[#111C2E]/92 dark:shadow-2xl dark:shadow-black/40">
                <div className="flex items-center gap-3">
                  {currentSlide.businessLogo ? (
                    <Image
                      src={currentSlide.businessLogo}
                      alt={currentSlide.businessName}
                      width={44}
                      height={44}
                      unoptimized
                      className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-[#253247]"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                      <Store size={20} aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {currentSlide.businessName}
                    </p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {currentSlide.location}
                    </p>
                  </div>
                </div>

                <div className="my-3.5 h-px bg-slate-100 dark:bg-[#253247]" />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Starting price
                  </span>
                  <span className="text-base font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatPrice(currentSlide.price)}
                  </span>
                </div>

                {subServices.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 dark:border-[#253247]">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      <Layers3 size={12} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      Options
                    </p>
                    {subServices.map((sub) => (
                      <div
                        key={sub.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-[#0B1220]"
                      >
                        <span className="truncate text-xs text-slate-700 dark:text-slate-200">
                          {sub.name}
                        </span>
                        <span className="shrink-0 text-xs font-semibold tabular-nums text-blue-600 dark:text-blue-400">
                          {formatPrice(sub.price)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom slide indicators */}
          <div className="flex shrink-0 items-center justify-between gap-4 border-t border-slate-200/70 pt-3 dark:border-[#253247]">
            <div className="flex items-center gap-1.5">
              {slides.map((slide, index) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={`Go to slide ${index + 1}`}
                  onClick={() => setActiveIndex(index)}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    activeIndex === index
                      ? "w-8 bg-blue-600 dark:bg-blue-400"
                      : "w-2 bg-slate-300 hover:bg-slate-400 dark:bg-slate-700 dark:hover:bg-slate-500"
                  }`}
                />
              ))}
            </div>
            <span className="hidden text-[11px] font-medium text-slate-500 dark:text-slate-400 sm:inline">
              Featured on Buzaid
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
