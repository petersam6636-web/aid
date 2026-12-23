"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowUpRight, ChevronLeft, ChevronRight, MapPin, Store } from "lucide-react";
import type { Database } from "@/types";
import { useApp } from "@/lib/useApp";

type HeroSectionProps = { supabase: SupabaseClient<Database> };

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

const fallback = (
  id: string,
  category: string,
  title: string,
  description: string,
  businessName: string,
  location: string,
): HeroSlide => ({
  id, category, title, description, businessName, location,
  projectId: null, imageUrl: null, price: null, businessLogo: null,
  subServices: [], isFallback: true,
});

const FALLBACK_SLIDES: HeroSlide[] = [
  fallback("fallback-1", "Welcome to Buzaid", "Everything you need, in one place.",
    "Discover businesses and services around you. Find the right people for the things that matter.",
    "Discover Buzaid", "Explore local services"),
  fallback("fallback-2", "Discover more", "Find services that make life easier.",
    "Explore different services, compare available options and connect with businesses effortlessly.",
    "Your marketplace", "Services around you"),
  fallback("fallback-3", "Simple, smart, convenient", "Your next great service starts here.",
    "Discover local businesses and enjoy a simpler way to access the services you need.",
    "Buzaid Marketplace", "Made for everyday life"),
];

const SLIDE_INTERVAL = 6500;

const arrowButton =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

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

function getStorageImageUrl(supabase: SupabaseClient<Database>, path: string | null) {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return supabase.storage.from("attachments").getPublicUrl(path).data.publicUrl;
}

export default function HeroSection({ supabase }: HeroSectionProps) {
  const router = useRouter();
  const { userId, authReady } = useApp();
  const [slides, setSlides] = useState<HeroSlide[]>(FALLBACK_SLIDES);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);

  const loadServices = useCallback(async () => {
    const showSlides = (next: HeroSlide[]) => {
      setSlides(next);
      setActiveIndex(0);
    };

    try {
      setLoading(true);

      const { data, error } = await supabase
        .from("services")
        .select(`
          id, project_id, service_name, category, description, price, image_url, created_at,
          project:project!services_project_id_fkey (
            id, business_name, business_logo, category, description,
            country, city, town, village, suburb
          )
        `)
        .order("created_at", { ascending: false })
        .limit(40);

      if (error) throw error;

      const available = ((data ?? []) as unknown as ServiceRecord[]).flatMap((service) => {
        const business = Array.isArray(service.project) ? service.project[0] : service.project;
        return business && service.service_name?.trim() ? [{ service, business }] : [];
      });

      if (available.length === 0) {
        showSlides(FALLBACK_SLIDES);
        return;
      }

      const ids = available.map((item) => item.service.id);
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

      // Popularity = non-cancelled queue requests in the last 30 days.
      const [queues, subs] = await Promise.all([
        supabase
          .from("service_queues")
          .select("service_id")
          .in("service_id", ids)
          .eq("cancelled", false)
          .gte("created_at", thirtyDaysAgo)
          .limit(5000),
        supabase
          .from("service_sub")
          .select("id, service_id, name, description, price, image_url, created_at")
          .in("service_id", ids)
          .order("created_at", { ascending: false })
          .limit(150),
      ]);

      if (queues.error) throw queues.error;
      if (subs.error) throw subs.error;

      const popularity: Record<string, number> = {};
      (queues.data ?? []).forEach((queue: { service_id: string }) => {
        popularity[queue.service_id] = (popularity[queue.service_id] || 0) + 1;
      });

      const subMap: Record<string, SubService[]> = {};
      ((subs.data ?? []) as SubService[]).forEach((sub) => {
        (subMap[sub.service_id] ??= []).push({
          ...sub,
          image_url: getStorageImageUrl(supabase, sub.image_url),
        });
      });

      const ranked = available
        .map(({ service, business }) => {
          const options = subMap[service.id] ?? [];
          const image = getStorageImageUrl(supabase, service.image_url);
          const slide: HeroSlide = {
            id: service.id,
            projectId: service.project_id,
            title: service.service_name,
            description:
              service.description ||
              `Explore ${service.service_name} from ${business.business_name}.`,
            category: service.category || "Popular service",
            imageUrl: image || options.find((o) => o.image_url)?.image_url || null,
            price: service.price,
            businessName: business.business_name,
            businessLogo: getStorageImageUrl(supabase, business.business_logo),
            location: getLocation(business),
            subServices: options,
          };
          return { slide, score: popularity[service.id] || 0, hasImage: Boolean(image) };
        })
        .sort((a, b) => b.score - a.score || Number(b.hasImage) - Number(a.hasImage))
        .slice(0, 10)
        .map((item) => item.slide);

      showSlides(ranked);
    } catch (error) {
      console.error("HeroSection loading error:", error);
      showSlides(FALLBACK_SLIDES);
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  // Auto slide. The timer restarts after every slide change.
  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const timer = window.setTimeout(() => {
      setActiveIndex((current) => (current + 1) % slides.length);
    }, SLIDE_INTERVAL);
    return () => window.clearTimeout(timer);
  }, [activeIndex, paused, slides.length]);

  const slide = slides[activeIndex] ?? FALLBACK_SLIDES[0];
  const options = slide.subServices.slice(0, 3);

  const move = (step: number) =>
    setActiveIndex((current) => (current + step + slides.length) % slides.length);

  const handleExplore = () => {
    if (slide.projectId) {
      const path = `/home/${encodeURIComponent(slide.projectId)}`;
      router.push(authReady && !userId ? `/register?next=${encodeURIComponent(path)}` : path);
      return;
    }
    document.getElementById("nearby-projects")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8 lg:px-8 lg:py-6">
      <style>{`@keyframes hero-progress { from { transform: scaleX(0); } }`}</style>

      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-xl shadow-blue-900/5 transition-colors duration-300 dark:border-slate-700 dark:bg-[#111C2E] dark:shadow-black/30"
      >
        <div key={slide.id} className="hero-enter grid lg:min-h-[460px] lg:grid-cols-2">
          {/* Picture */}
          <div className="relative min-h-[230px] sm:min-h-[320px] lg:order-2">
            {slide.imageUrl ? (
              <div
                role="img"
                aria-label={slide.title}
                className="absolute inset-0 bg-cover bg-center"
                style={{ backgroundImage: `url("${slide.imageUrl}")` }}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-blue-500 to-blue-800 dark:from-blue-700 dark:to-[#0B1B36]">
                <Store size={96} strokeWidth={1.2} className="text-white/80" aria-hidden="true" />
              </div>
            )}

            {options.length > 0 && (
              <ul className="absolute inset-x-4 bottom-4 hidden rounded-2xl bg-white/95 px-4 py-2 shadow-lg backdrop-blur dark:bg-[#0B1220]/90 sm:block">
                {options.map((option) => (
                  <li key={option.id} className="flex justify-between gap-3 py-1.5 text-sm">
                    <span className="truncate text-slate-700 dark:text-slate-200">{option.name}</span>
                    <span className="shrink-0 font-bold text-slate-900 dark:text-white">
                      {formatPrice(option.price)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Text */}
          <div className="flex min-w-0 flex-col justify-center p-6 sm:p-10 lg:order-1">
            <span className="w-fit rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
              {slide.category}
            </span>

            <h1 className="mt-4 line-clamp-3 break-words text-3xl font-extrabold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-4xl lg:text-5xl">
              {slide.title}
            </h1>

            <p className="mt-4 line-clamp-3 max-w-md text-base leading-7 text-slate-600 dark:text-slate-300">
              {slide.description}
            </p>

            <div className="mt-6 flex items-center gap-3 border-y border-slate-200 py-4 dark:border-slate-700">
              {slide.businessLogo ? (
                <Image
                  src={slide.businessLogo}
                  alt=""
                  width={48}
                  height={48}
                  unoptimized
                  className="h-12 w-12 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  <Store size={22} aria-hidden="true" />
                </span>
              )}

              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-slate-900 dark:text-white">{slide.businessName}</p>
                <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-500 dark:text-slate-400">
                  <MapPin size={14} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{slide.location}</span>
                </p>
              </div>

              {!slide.isFallback && (
                <div className="shrink-0 text-right">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Price</p>
                  <p className="font-extrabold text-slate-900 dark:text-white">{formatPrice(slide.price)}</p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleExplore}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-7 py-3.5 text-sm font-bold text-white transition-colors hover:bg-blue-700 active:scale-95 dark:hover:bg-blue-500 sm:w-fit"
            >
              {slide.isFallback ? "Explore services" : "Explore service"}
              <ArrowUpRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Slide controls */}
        <div className="flex items-center gap-3 border-t border-slate-200 px-6 py-3 dark:border-slate-700 sm:px-10">
          <div className="flex min-w-0 flex-1 gap-1.5">
            {slides.map((item, index) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Go to slide ${index + 1}`}
                aria-current={activeIndex === index}
                onClick={() => setActiveIndex(index)}
                className="h-6 max-w-12 flex-1"
              >
                <span className="block h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  {activeIndex === index && (
                    <span
                      className="block h-full origin-left bg-blue-600 dark:bg-blue-400"
                      style={paused ? undefined : { animation: `hero-progress ${SLIDE_INTERVAL}ms linear` }}
                    />
                  )}
                </span>
              </button>
            ))}
          </div>

          <button type="button" aria-label="Previous slide" onClick={() => move(-1)} className={arrowButton}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" aria-label="Next slide" onClick={() => move(1)} className={arrowButton}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {loading && (
        <p className="mt-3 text-center text-xs text-slate-600 dark:text-slate-400">
          Discovering services...
        </p>
      )}
    </section>
  );
}