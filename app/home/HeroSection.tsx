"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUpRight,
  BellRing,
  Clock,
  Store,
} from "lucide-react";
import { useApp } from "@/lib/useApp";

const HIGHLIGHTS = [
  {
    title: "Live queue tracking",
    description: "See your position and wait time from anywhere",
    icon: Clock,
  },
  {
    title: "Instant alerts",
    description: "Get notified for new messages and your turn",
    icon: BellRing,
  },
  {
    title: "Built for businesses",
    description: "Manage queues, services, customers, and sales",
    icon: Store,
  },
] as const;

export default function HeroSection() {
  const { userId, authReady } = useApp();

  const handleExploreNearby = () => {
    document.getElementById("nearby-projects")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

  return (
    <section
      aria-label="Welcome to Buzaid"
      className="mx-auto w-full max-w-6xl px-4 pb-2 pt-4 sm:px-6 sm:pt-6 lg:px-8"
    >
      <div className="relative overflow-hidden rounded-3xl border border-slate-900/10 bg-[#0B1220] shadow-xl shadow-slate-900/10 dark:border-[#253247] dark:shadow-2xl dark:shadow-black/45">
        {/* Static flagship Buzaid artwork */}
        <Image
          src="/buzaid-hero-banner.jpg"
          alt=""
          fill
          priority
          sizes="(max-width: 1152px) 100vw, 1152px"
          className="pointer-events-none object-cover object-right select-none"
        />

        {/* Gentle mobile-only edge blend so white copy stays crisp over bottom ribbons */}
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B1220]/75 via-[#0B1220]/25 to-transparent lg:hidden"
          aria-hidden="true"
        />

        {/* Foreground content */}
        <div className="relative z-10 grid items-center gap-8 p-6 sm:p-9 lg:min-h-[420px] lg:grid-cols-[minmax(0,1.18fr)_minmax(0,0.82fr)] lg:gap-12 lg:p-12">
          {/* Left primary message */}
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white p-1 shadow-sm">
                <Image
                  src="/logo.png"
                  alt=""
                  width={24}
                  height={24}
                  className="h-full w-full object-contain"
                  priority
                />
              </div>
              <p className="text-xs font-semibold text-blue-200 sm:text-[13px]">
                Buzaid <span className="mx-1 text-blue-300/60" aria-hidden="true">·</span> Business &amp; Queue Platform
              </p>
            </div>

            <h1 className="mt-5 max-w-xl text-3xl font-bold leading-[1.1] tracking-tight text-white text-balance sm:text-4xl lg:text-[46px]">
              Skip the wait. Connect with local services.
            </h1>

            <p className="mt-4 max-w-lg text-sm leading-relaxed text-slate-300 sm:text-[15px]">
              Discover trusted businesses around you, join queues live from your
              phone, and get alerted the moment it&apos;s your turn — all in one
              fast, modern platform.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleExploreNearby}
                className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#2563EB] px-5 text-sm font-semibold text-white shadow-lg shadow-blue-950/40 transition hover:bg-blue-500 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1220]"
              >
                Explore nearby
                <ArrowDown size={15} aria-hidden="true" />
              </button>

              {authReady && userId ? (
                <Link
                  href="/queue"
                  prefetch
                  className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/20 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur-md transition hover:border-white/35 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  My queues
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              ) : (
                <Link
                  href="/register"
                  prefetch
                  className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/20 bg-white/10 px-5 text-sm font-semibold text-white backdrop-blur-md transition hover:border-white/35 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  Get started
                  <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              )}
            </div>

            <p className="mt-7 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-300/90">
              <span>Salons &amp; barbers</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>Clinics</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>Restaurants</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span>Repair shops</span>
            </p>
          </div>

          {/* Right translucent feature showcase card (desktop) */}
          <div className="hidden min-w-0 lg:block">
            <div className="rounded-2xl border border-white/15 bg-[#0B1220]/55 p-6 text-white backdrop-blur-xl shadow-2xl shadow-black/30">
              <p className="text-xs font-semibold text-blue-200">
                Why people choose Buzaid
              </p>

              <ul className="mt-4 divide-y divide-white/10">
                {HIGHLIGHTS.map(({ title, description, icon: Icon }) => (
                  <li
                    key={title}
                    className="flex items-start gap-3.5 py-3.5 first:pt-1 last:pb-1"
                  >
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-sky-200">
                      <Icon size={17} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-snug text-white">
                        {title}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                        {description}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="mt-4 border-t border-white/10 pt-4">
                <Link
                  href="/explore"
                  prefetch
                  className="group inline-flex w-full items-center justify-between text-xs font-semibold text-blue-200 transition hover:text-white"
                >
                  <span>Browse all local businesses</span>
                  <ArrowUpRight
                    size={15}
                    className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
