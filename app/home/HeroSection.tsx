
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
        className="group relative isolate h-[440px] overflow-hidden rounded-3xl border border-blue-900/20 bg-gradient-to-br from-[#0B1733] via-[#12337A] to-[#2563EB] shadow-xl shadow-blue-950/15 transition-colors dark:border-blue-400/20 dark:from-[#080F1C] dark:via-[#0F2452] dark:to-[#1D4ED8] dark:shadow-[0_24px_60px_-24px_rgba(37,99,235,0.4)] sm:h-[410px] lg:h-[410px]"
      >
        {/* Background image in crisp natural color */}
        {currentSlide.imageUrl ? (
          <div
            key={currentSlide.id}
            className="absolute inset-0 bg-cover bg-center transition-transform duration-700 group-hover:scale-[1.03]"
            style={{
              backgroundImage: `url("${currentSlide.imageUrl}")`,
            }}
          />
        ) : (
          <div className="absolute inset-0 overflow-hidden">
            <div className="absolute -right-20 -top-24 h-80 w-80 rounded-full bg-sky-400/25 blur-3xl" />
            <div className="absolute -bottom-24 left-1/4 h-72 w-72 rounded-full bg-blue-500/30 blur-3xl" />
            <div
              className="absolute inset-0 opacity-[0.07]"
              style={{
                backgroundImage:
                  "radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)",
                backgroundSize: "24px 24px",
              }}
            />
          </div>
        )}

        {/* Balanced Deep Navy -> Electric Blue scrim */}
        <div
          className={
            currentSlide.imageUrl
              ? "absolute inset-0 bg-gradient-to-r from-[#081229]/95 via-[#0F2863]/82 to-[#1D4ED8]/35 dark:from-[#070E1B]/95 dark:via-[#0D214C]/85 dark:to-[#1E40AF]/40"
              : "absolute inset-0 bg-gradient-to-br from-[#0B1733]/75 via-[#173B94]/45 to-[#2563EB]/35"
          }
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#081229]/75 to-transparent" />

        {/* Subtle geometric accent rings */}
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -bottom-28 -left-16 h-64 w-64 rounded-full border border-white/10" />

        {/* Content wrapper strictly bounded inside hero height */}
        <div className="relative z-10 flex h-full flex-col justify-between p-5 sm:p-7 lg:p-8">
          {/* Top bar */}
          <div className="flex shrink-0 items-center justify-between gap-3">
            <div className="inline-flex max-w-[70%] items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3 py-1 text-white backdrop-blur-md">
              <Sparkles size={13} className="shrink-0 text-sky-300" aria-hidden="true" />
              <span className="truncate text-[11px] font-semibold uppercase tracking-wider">
                {currentSlide.category}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {loading && (
                <span className="hidden items-center gap-1.5 text-[11px] font-medium text-blue-100 sm:inline-flex">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-300" />
                  Updating
                </span>
              )}
              {slides.length > 1 && (
                <div className="flex items-center gap-1 rounded-full border border-white/20 bg-[#081229]/35 p-1 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Previous slide"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-white/90 transition hover:bg-white/20 hover:text-white"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span className="min-w-[40px] text-center text-[11px] font-semibold tabular-nums text-white">
                    {String(activeIndex + 1).padStart(2, "0")}/{String(slides.length).padStart(2, "0")}
                  </span>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Next slide"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-white/90 transition hover:bg-white/20 hover:text-white"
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
            className="hero-enter my-auto grid min-h-0 items-center gap-6 py-3 lg:grid-cols-[minmax(0,1fr)_316px] lg:gap-8"
          >
            {/* Left column */}
            <div className="min-w-0">
              <h1 className="line-clamp-3 text-3xl font-bold leading-[1.12] tracking-tight text-white sm:line-clamp-2 sm:text-4xl lg:text-[40px]">
                {currentSlide.title}
              </h1>

              <p className="mt-3 line-clamp-3 max-w-xl text-sm leading-relaxed text-blue-100/90 sm:line-clamp-2 sm:text-[15px]">
                {currentSlide.description}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-blue-100 sm:text-[13px]">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <MapPin size={14} className="shrink-0 text-sky-300" aria-hidden="true" />
                  <span className="truncate">{currentSlide.location}</span>
                </span>

                {!currentSlide.isFallback && (
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-semibold text-white backdrop-blur-sm">
                    <Tag size={13} className="shrink-0 text-sky-300" aria-hidden="true" />
                    <span>{formatPrice(currentSlide.price)}</span>
                  </span>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3 sm:mt-5">
                <button
                  type="button"
                  onClick={handleExplore}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-[#1D4ED8] shadow-lg shadow-slate-950/25 transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#12337A]"
                >
                  {currentSlide.isFallback ? "Explore services" : "Explore service"}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </button>

                <span className="inline-flex items-center gap-1.5 truncate rounded-full border border-white/20 bg-[#081229]/30 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm lg:hidden">
                  <Store size={13} className="shrink-0 text-sky-300" aria-hidden="true" />
                  <span className="truncate">{currentSlide.businessName}</span>
                </span>
              </div>
            </div>

            {/* Right spotlight card — frosted navy glass harmoniously matched to hero */}
            <div className="hidden lg:block">
              {currentSlide.isFallback ? (
                <div className="rounded-2xl border border-white/15 bg-[#08132B]/70 p-4 shadow-2xl shadow-slate-950/35 ring-1 ring-inset ring-white/10 backdrop-blur-xl">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                    Why Buzaid
                  </p>
                  <div className="mt-3 space-y-2.5">
                    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/25 text-sky-300">
                        <Store size={16} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          Local businesses
                        </p>
                        <p className="truncate text-[11px] text-blue-100/75">
                          Trusted services near you
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/25 text-sky-300">
                        <Clock size={16} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          Skip long waits
                        </p>
                        <p className="truncate text-[11px] text-blue-100/75">
                          Join and track queues live
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/25 text-sky-300">
                        <BellRing size={16} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-white">
                          Instant updates
                        </p>
                        <p className="truncate text-[11px] text-blue-100/75">
                          Get notified when it&apos;s your turn
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleExplore}
                  className="block w-full rounded-2xl border border-white/15 bg-[#08132B]/72 p-4 text-left shadow-2xl shadow-slate-950/35 ring-1 ring-inset ring-white/10 backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-300/35 hover:bg-[#08132B]/82 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <div className="flex items-center gap-3">
                    {currentSlide.businessLogo ? (
                      <Image
                        src={currentSlide.businessLogo}
                        alt={currentSlide.businessName}
                        width={44}
                        height={44}
                        unoptimized
                        className="h-11 w-11 shrink-0 rounded-xl border border-white/20 bg-white object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-blue-500/25 text-sky-200">
                        <Store size={20} aria-hidden="true" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-white">
                        {currentSlide.businessName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-blue-100/75">
                        <MapPin size={11} className="shrink-0 text-sky-300" aria-hidden="true" />
                        <span className="truncate">{currentSlide.location}</span>
                      </p>
                    </div>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white/90">
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </span>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.08] px-3 py-2.5">
                    <span className="text-xs font-medium text-blue-100/80">
                      Starting price
                    </span>
                    <span className="text-base font-bold tabular-nums text-white">
                      {formatPrice(currentSlide.price)}
                    </span>
                  </div>

                  {subServices.length > 0 ? (
                    <div className="mt-3 space-y-1.5">
                      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                        <Layers3 size={11} aria-hidden="true" />
                        Popular options
                      </p>
                      {subServices.map((sub) => (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.05] px-2.5 py-1.5"
                        >
                          <span className="truncate text-xs text-blue-50">
                            {sub.name}
                          </span>
                          <span className="shrink-0 text-xs font-semibold tabular-nums text-sky-300">
                            {formatPrice(sub.price)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center justify-between text-xs font-medium text-sky-200">
                      <span>View business &amp; queue</span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </div>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Bottom slide indicators */}
          <div className="flex shrink-0 items-center justify-between gap-4 border-t border-white/15 pt-3">
            <div className="flex items-center gap-1.5">
              {slides.map((slide, index) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={`Go to slide ${index + 1}`}
                  onClick={() => setActiveIndex(index)}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    activeIndex === index
                      ? "w-8 bg-white"
                      : "w-2 bg-white/35 hover:bg-white/60"
                  }`}
                />
              ))}
            </div>
            <span className="hidden text-[11px] font-medium text-blue-100/80 sm:inline">
              Featured on Buzaid
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
