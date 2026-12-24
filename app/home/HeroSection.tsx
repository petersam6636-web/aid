
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowUpRight,
  BellRing,
  ChevronLeft,
  ChevronRight,
  Clock,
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
    () => currentSlide.subServices.slice(0, 3),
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
        className="group relative flex min-h-[400px] w-full flex-col justify-between overflow-hidden rounded-3xl bg-[#0B1220] shadow-lg sm:min-h-[420px] lg:h-[450px]"
      >
        {/* Background image or deep navy/blue fallback backdrop */}
        {currentSlide.imageUrl ? (
          <div
            key={currentSlide.id}
            className="absolute inset-0 bg-cover bg-center brightness-[0.78] transition-transform duration-700 group-hover:scale-[1.03]"
            style={{
              backgroundImage: `url("${currentSlide.imageUrl}")`,
            }}
            aria-hidden="true"
          />
        ) : (
          <div
            className="absolute inset-0 bg-gradient-to-br from-[#081020] via-[#0E2145] to-[#1D4ED8]"
            aria-hidden="true"
          >
            <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-blue-500/25 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-28 left-1/4 h-72 w-72 rounded-full bg-sky-400/20 blur-3xl" />
          </div>
        )}

        {/* Soft balanced overlay so the photo stays clear while text remains readable */}
        {currentSlide.imageUrl && (
          <div
            className="pointer-events-none absolute inset-0 bg-[#0B1220]/35 bg-gradient-to-r from-[#0B1220]/35 via-transparent to-transparent"
            aria-hidden="true"
          />
        )}

        {/* Foreground content */}
        <div className="relative z-10 flex flex-1 flex-col justify-between p-6 sm:p-8 lg:p-10">
          {/* Main row */}
          <div className="grid flex-1 items-center gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-10">
            {/* Left copy column */}
            <div key={currentSlide.id + "-content"} className="hero-enter min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/25 bg-[#0B1220]/40 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-blue-100 backdrop-blur-md">
                  <Sparkles size={12} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{currentSlide.category}</span>
                </span>

                {loading && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-400" />
                    Updating
                  </span>
                )}
              </div>

              <h1
                className={`mt-4 line-clamp-2 text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-4xl lg:text-[42px] ${
                  currentSlide.imageUrl ? "drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]" : ""
                }`}
              >
                {currentSlide.title}
              </h1>

              <p
                className={`mt-3 line-clamp-3 max-w-xl text-sm leading-relaxed text-white/95 sm:text-[15px] ${
                  currentSlide.imageUrl ? "drop-shadow-[0_1px_8px_rgba(0,0,0,0.65)]" : "text-slate-200"
                }`}
              >
                {currentSlide.description}
              </p>

              <div
                className={`mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-white/95 sm:text-sm ${
                  currentSlide.imageUrl ? "drop-shadow-[0_1px_6px_rgba(0,0,0,0.6)]" : "text-slate-200"
                }`}
              >
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <MapPin
                    size={15}
                    className="shrink-0 text-blue-400"
                    aria-hidden="true"
                  />
                  <span className="truncate">{currentSlide.location}</span>
                </span>

                {!currentSlide.isFallback && (
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-white">
                    <Tag
                      size={14}
                      className="shrink-0 text-blue-400"
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">
                      {formatPrice(currentSlide.price)}
                    </span>
                  </span>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleExplore}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-md shadow-blue-950/40 transition hover:bg-blue-500 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220]"
                >
                  {currentSlide.isFallback ? "Explore services" : "Explore service"}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </button>

                {!currentSlide.isFallback && (
                  <button
                    type="button"
                    onClick={handleExplore}
                    className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/20 lg:hidden"
                  >
                    <Store
                      size={14}
                      className="shrink-0 text-blue-300"
                      aria-hidden="true"
                    />
                    <span className="truncate">{currentSlide.businessName}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Right glass showcase card (desktop) */}
            <div className="hidden min-w-0 lg:block">
              {currentSlide.isFallback ? (
                <div className="rounded-2xl border border-white/15 bg-white/10 p-5 text-white backdrop-blur-xl">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-200">
                    Why Buzaid
                  </p>
                  <div className="mt-3.5 space-y-2.5">
                    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/25 text-blue-200">
                        <Store size={17} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          Local businesses
                        </p>
                        <p className="truncate text-xs text-slate-300">
                          Salons, clinics, repairs &amp; more nearby
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/25 text-blue-200">
                        <Clock size={17} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          Live queue tracking
                        </p>
                        <p className="truncate text-xs text-slate-300">
                          Monitor your position without waiting
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/25 text-blue-200">
                        <BellRing size={17} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          Instant updates
                        </p>
                        <p className="truncate text-xs text-slate-300">
                          Alerts when it&apos;s almost your turn
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleExplore}
                  className="w-full rounded-2xl border border-white/20 bg-[#0B1220]/45 p-5 text-left text-white backdrop-blur-xl transition hover:border-blue-300/45 hover:bg-[#0B1220]/55"
                >
                  <div className="flex items-center gap-3.5">
                    {currentSlide.businessLogo ? (
                      <Image
                        src={currentSlide.businessLogo}
                        alt={currentSlide.businessName}
                        width={46}
                        height={46}
                        unoptimized
                        className="h-11 w-11 shrink-0 rounded-xl border border-white/20 object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-500/25 text-blue-200">
                        <Store size={20} aria-hidden="true" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">
                        {currentSlide.businessName}
                      </p>
                      <p className="truncate text-xs text-slate-300">
                        {currentSlide.location}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex items-end justify-between gap-3 border-t border-white/15 pt-3.5">
                    <div>
                      <p className="text-[10px] font-medium uppercase tracking-wider text-blue-200/80">
                        Starting from
                      </p>
                      <p className="mt-0.5 text-lg font-bold tabular-nums text-white">
                        {formatPrice(currentSlide.price)}
                      </p>
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-lg bg-blue-600/80 px-2.5 py-1 text-xs font-semibold text-white">
                      View
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </span>
                  </div>

                  {subServices.length > 0 && (
                    <div className="mt-3.5 border-t border-white/15 pt-3">
                      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200/80">
                        <Layers3 size={12} aria-hidden="true" />
                        Popular options
                      </div>
                      <div className="space-y-1.5">
                        {subServices.map((sub) => (
                          <div
                            key={sub.id}
                            className="flex items-center justify-between gap-2 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs"
                          >
                            <span className="truncate font-medium text-white">
                              {sub.name}
                            </span>
                            {sub.price !== null && (
                              <span className="shrink-0 tabular-nums text-blue-200">
                                {formatPrice(sub.price)}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Bottom slide controls */}
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-white/15 pt-4">
            <div className="flex items-center gap-1.5">
              {slides.map((slide, index) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={`Go to slide ${index + 1}`}
                  onClick={() => setActiveIndex(index)}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    activeIndex === index
                      ? "w-7 bg-blue-400"
                      : "w-1.5 bg-white/35 hover:bg-white/60"
                  }`}
                />
              ))}
            </div>

            {slides.length > 1 && (
              <div className="flex items-center gap-1.5">
                <span className="mr-1 text-[11px] font-semibold tabular-nums text-slate-300">
                  {String(activeIndex + 1).padStart(2, "0")} /{" "}
                  {String(slides.length).padStart(2, "0")}
                </span>
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Previous slide"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white backdrop-blur-md transition hover:bg-white/20"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Next slide"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white backdrop-blur-md transition hover:bg-white/20"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

