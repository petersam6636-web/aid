
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  MapPin,
  Sparkles,
  Store,
  Tag,
  Clock3,
  Layers3,
} from "lucide-react";
import type { Database } from "@/types";

type HeroSectionProps = {
  supabase: SupabaseClient<Database>;
  onExploreService?: (serviceId: string) => void;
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
  serviceId: string | null;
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
    serviceId: null,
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
    serviceId: null,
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
    serviceId: null,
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
  return [business.town, business.city, business.country]
    .filter(Boolean)
    .join(", ") || "Location available on request";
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
    serviceId: service.id,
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

export default function HeroSection({
  supabase,
  onExploreService,
}: HeroSectionProps) {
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
            town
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

  const nextSlide = () => {
    setActiveIndex((current) => (current + 1) % slides.length);
  };

  const previousSlide = () => {
    setActiveIndex(
      (current) => (current - 1 + slides.length) % slides.length
    );
  };

  const handleExplore = () => {
    if (currentSlide.serviceId && onExploreService) {
      onExploreService(currentSlide.serviceId);
      return;
    }

    if (currentSlide.serviceId) {
      window.location.assign(
        `/services?id=${currentSlide.serviceId}`
      );
      return;
    }

    window.location.assign("/services");
  };

  const subServices = useMemo(
    () => currentSlide.subServices.slice(0, 3),
    [currentSlide]
  );

  return (
    <section className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-8 lg:px-8">
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="group relative isolate min-h-[470px] overflow-hidden rounded-[28px] border border-blue-300/70 bg-gradient-to-br from-blue-100 via-blue-50 to-white shadow-[0_25px_80px_-30px_rgba(37,99,235,0.24)] transition-colors dark:border-blue-500/30 dark:bg-[#0B1220] dark:shadow-[0_25px_80px_-30px_rgba(0,0,0,0.65)] sm:min-h-[560px] sm:rounded-[36px] lg:min-h-[580px]"
      >
        {/* Background image */}
        <div
          key={currentSlide.id}
          className="absolute inset-0 bg-cover bg-center transition-all duration-1000"
          style={{
            backgroundImage: currentSlide.imageUrl
              ? `url("${currentSlide.imageUrl}")`
              : undefined,
          }}
        />

        {/* Background fallback decoration */}
        {!currentSlide.imageUrl && (
          <div className="absolute inset-0 overflow-hidden bg-gradient-to-br from-blue-100 via-blue-50 to-sky-100 dark:from-[#123D70] dark:via-[#0D2850] dark:to-[#07152B]">
            <div className="absolute -right-20 -top-28 h-[400px] w-[400px] rounded-full bg-blue-500/30 blur-[100px] dark:bg-blue-500/30" />
            <div className="absolute -bottom-40 right-1/4 h-[400px] w-[400px] rounded-full bg-sky-400/30 blur-[100px] dark:bg-cyan-500/15" />
          </div>
        )}

        {/* Image overlays */}
        <div className="absolute inset-0 bg-gradient-to-r from-blue-50/90 via-blue-50/80 to-blue-100/55 dark:from-[#06152A]/95 dark:via-[#0B2450]/85 dark:to-[#06152A]/55" />
        <div className="absolute inset-0 bg-gradient-to-t from-blue-100/60 via-transparent to-blue-50/10 dark:from-[#06152A]/80 dark:via-transparent dark:to-[#06152A]/10" />

        {/* Decorative elements */}
        <div className="pointer-events-none absolute -right-20 -top-24 h-96 w-96 rounded-full border border-blue-700/15 dark:border-blue-200/15" />
        <div className="pointer-events-none absolute -right-5 -top-9 h-80 w-80 rounded-full border border-blue-700/15 dark:border-blue-200/15" />

        <div className="relative z-10 flex min-h-[470px] flex-col justify-between p-5 sm:min-h-[560px] sm:p-10 lg:min-h-[580px] lg:p-12 xl:p-14">

          {/* Top information */}
          <div className="flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-300 bg-blue-100/90 px-3.5 py-2 text-blue-950 backdrop-blur-md dark:border-blue-200/20 dark:bg-blue-950/50 dark:text-blue-50">
              <Sparkles size={14} className="text-blue-600 dark:text-blue-300" />
              <span className="text-[10px] font-bold uppercase tracking-[0.17em] sm:text-xs">
                {currentSlide.category}
              </span>
            </div>

            <div className="hidden items-center gap-2 rounded-full border border-blue-200 bg-blue-50/90 px-4 py-2 text-blue-900 backdrop-blur-md dark:border-blue-200/20 dark:bg-blue-950/40 dark:text-blue-100 sm:flex">
              <span className="h-2 w-2 animate-pulse rounded-full bg-blue-600 dark:bg-blue-400" />
              <span className="text-xs font-medium">
                Discover with Buzaid
              </span>
            </div>
          </div>

          {/* Main content */}
          <div
            key={currentSlide.id + "-content"}
            className="hero-enter grid items-center gap-8 py-8 lg:grid-cols-[1fr_0.75fr] lg:gap-12 sm:py-14"
          >
            <div className="max-w-2xl">
              <div className="mb-5 flex items-center gap-2 text-blue-700 dark:text-blue-300">
                <span className="h-px w-8 bg-blue-600 dark:bg-blue-400" />
                <span className="text-xs font-semibold uppercase tracking-[0.2em]">
                  {currentSlide.isFallback
                    ? "Your local marketplace"
                    : "Featured discovery"}
                </span>
              </div>

              <h1 className="max-w-2xl text-4xl font-black leading-[1.08] tracking-tight text-slate-950 dark:text-white sm:text-5xl lg:text-[60px] xl:text-[68px]">
                {currentSlide.title}
              </h1>

              <p className="mt-5 max-w-xl text-sm leading-7 text-slate-600 dark:text-slate-300 sm:text-base lg:text-lg">
                {currentSlide.description}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs text-slate-600 dark:text-slate-300 sm:text-sm">
                <div className="flex items-center gap-2">
                  <MapPin size={15} className="text-blue-600 dark:text-blue-400" />
                  <span>{currentSlide.location}</span>
                </div>

                {!currentSlide.isFallback && (
                  <div className="flex items-center gap-2">
                    <Tag size={15} className="text-blue-600 dark:text-blue-400" />
                    <span>{formatPrice(currentSlide.price)}</span>
                  </div>
                )}
              </div>

              <div className="mt-9 flex flex-wrap items-center gap-3">
                <button
                  onClick={handleExplore}
                  className="inline-flex items-center justify-center gap-3 rounded-xl bg-blue-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-900/20 transition-all duration-300 hover:-translate-y-1 hover:bg-blue-700 active:scale-95 dark:shadow-blue-900/30 dark:hover:bg-blue-500"
                >
                  {currentSlide.isFallback
                    ? "Explore services"
                    : "Explore service"}
                  <ArrowUpRight size={18} />
                </button>

                <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/90 px-4 py-3 text-sm text-blue-900 backdrop-blur-md dark:border-blue-200/20 dark:bg-blue-950/40 dark:text-blue-100">
                  <Sparkles size={16} className="text-blue-600 dark:text-blue-300" />
                  <span>Discover something new</span>
                </div>
              </div>
            </div>

            {/* Business information card */}
            <div className="hidden lg:flex justify-end">
              <div className="w-full max-w-[340px] rounded-[26px] border border-blue-200 bg-blue-50/90 p-5 shadow-xl shadow-blue-950/10 backdrop-blur-xl dark:border-blue-200/20 dark:bg-blue-950/55 dark:shadow-2xl">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-slate-600 dark:text-white/70">
                    <Store size={16} />
                    <span className="text-xs font-semibold uppercase tracking-wider">
                      Business spotlight
                    </span>
                  </div>

                  <Sparkles size={17} className="text-blue-600 dark:text-blue-300" />
                </div>

                <div className="mt-7 flex items-center gap-3">
                  {currentSlide.businessLogo ? (
                    <Image
                      src={currentSlide.businessLogo}
                      alt={currentSlide.businessName}
                      width={56}
                      height={56}
                      unoptimized
                      className="h-14 w-14 rounded-2xl object-cover border border-white/20 bg-white/10"
                    />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/20 text-blue-300">
                      <Store size={26} />
                    </div>
                  )}

                  <div className="min-w-0">
                    <p className="truncate font-bold text-slate-950 dark:text-white">
                      {currentSlide.businessName}
                    </p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      {currentSlide.location}
                    </p>
                  </div>
                </div>

                <div className="my-6 h-px bg-blue-100 dark:bg-white/15" />

                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    Starting price
                  </span>
                  <span className="text-lg font-extrabold text-slate-950 dark:text-white">
                    {formatPrice(currentSlide.price)}
                  </span>
                </div>

                {subServices.length > 0 && (
                  <>
                    <div className="my-5 h-px bg-blue-100 dark:bg-white/15" />

                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                      <Layers3 size={15} className="text-blue-600 dark:text-blue-300" />
                      Available options
                    </div>

                    <div className="mt-3 space-y-2">
                      {subServices.map((sub) => (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-blue-100/80 px-3 py-2.5 dark:bg-blue-900/50"
                        >
                          <span className="truncate text-xs text-slate-700 dark:text-slate-200">
                            {sub.name}
                          </span>
                          <span className="shrink-0 text-xs font-bold text-blue-800 dark:text-white">
                            {formatPrice(sub.price)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <div className="mt-6 flex items-center gap-2 text-xs text-blue-700 dark:text-blue-200">
                  <Clock3 size={14} />
                  <span>Discover local services on Buzaid</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom navigation */}
          <div className="flex items-center justify-between gap-4 border-t border-blue-100 pt-5 dark:border-white/15">
            <div className="flex items-center gap-2">
              {slides.map((slide, index) => (
                <button
                  key={slide.id}
                  aria-label={`Go to slide ${index + 1}`}
                  onClick={() => setActiveIndex(index)}
                  className={`h-1.5 rounded-full transition-all duration-500 ${
                    activeIndex === index
                      ? "w-10 bg-blue-600 dark:bg-blue-400"
                      : "w-3 bg-blue-300 hover:bg-blue-500 dark:bg-blue-200/30 dark:hover:bg-blue-200/60"
                  }`}
                />
              ))}

              <span className="ml-3 hidden text-xs text-slate-500 dark:text-white/60 sm:inline">
                {String(activeIndex + 1).padStart(2, "0")} /{" "}
                {String(slides.length).padStart(2, "0")}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={previousSlide}
                aria-label="Previous slide"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-blue-300 bg-blue-100/80 text-blue-800 transition hover:bg-blue-200 active:scale-90 dark:border-blue-200/25 dark:bg-blue-900/50 dark:text-blue-100 dark:hover:bg-blue-800/70"
              >
                <ArrowLeft size={17} />
              </button>

              <button
                onClick={nextSlide}
                aria-label="Next slide"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-blue-300 bg-blue-100/80 text-blue-800 transition hover:bg-blue-200 active:scale-90 dark:border-blue-200/25 dark:bg-blue-900/50 dark:text-blue-100 dark:hover:bg-blue-800/70"
              >
                <ArrowRight size={17} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {loading && (
        <div className="mt-3 flex items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <span className="h-2 w-2 animate-pulse rounded-full bg-blue-500" />
          Discovering services...
        </div>
      )}
    </section>
  );
}
