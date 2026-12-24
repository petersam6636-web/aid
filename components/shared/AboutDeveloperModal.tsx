"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import {
  ChevronRight,
  Code2,
  ExternalLink,
  Globe,
  GraduationCap,
  Layers,
  X,
} from "lucide-react";

const DEVELOPER_LOGO = "/assets/aistudio/business-logo_ddfa5c68.jpg";

const DEVELOPER_APPS = [
  {
    name: "HouseHubb",
    domain: "househubb.vercel.app",
    href: "https://househubb.vercel.app",
  },
  {
    name: "EaseWay",
    domain: "easeway-chi.vercel.app",
    href: "https://easeway-chi.vercel.app",
  },
  {
    name: "ServeNext",
    domain: "servenext-site.vercel.app",
    href: "https://servenext-site.vercel.app",
  },
] as const;

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1220]";

const emptySubscribe = () => () => {};

export function AboutDeveloperCard({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`group flex w-full items-center gap-4 text-left transition-colors ${focusRing} ${
          embedded
            ? "rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 hover:border-blue-400 hover:bg-blue-50/60 dark:border-[#253247] dark:bg-[#0B1220] dark:hover:border-blue-500/60 dark:hover:bg-[#172A46] sm:p-4"
            : "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-blue-400 hover:bg-blue-50/50 dark:border-[#253247] dark:bg-[#111C2E] dark:hover:border-blue-500/60 dark:hover:bg-[#172A46] sm:p-5"
        }`}
      >
        <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-slate-200/80 bg-[#0B1220] shadow-sm dark:border-blue-500/30">
          <Image
            src={DEVELOPER_LOGO}
            alt="DevCraft logo"
            fill
            sizes="48px"
            unoptimized
            className="object-cover"
          />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold text-slate-900 dark:text-white">
              About developer
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-600/15 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/25">
              <Code2 size={11} aria-hidden="true" />
              DevCraft
            </span>
          </span>
          <span className="mt-0.5 block truncate text-sm text-slate-500 dark:text-slate-400">
            Meet Solomon Arthur, creator of Buzaid and explore more apps.
          </span>
        </span>

        <ChevronRight
          size={20}
          aria-hidden="true"
          className="shrink-0 text-slate-400 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-blue-600 dark:group-hover:text-blue-400 motion-reduce:transition-none"
        />
      </button>

      {mounted &&
        open &&
        createPortal(
          <div
            role="presentation"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm sm:p-6"
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="about-developer-title"
              onClick={(event) => event.stopPropagation()}
              className="relative w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-3xl border border-slate-200/90 bg-white shadow-2xl shadow-slate-950/40 dark:border-[#253247] dark:bg-[#111C2E]"
            >
              {/* Deep Navy Hero Header */}
              <div className="relative overflow-hidden bg-[#0B1220] px-6 pb-14 pt-6 text-white">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-14 -top-16 h-48 w-48 rounded-full bg-blue-600/35 blur-3xl"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-12 -left-10 h-36 w-36 rounded-full bg-sky-400/20 blur-2xl"
                />

                <div className="relative flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-600/20 px-3 py-1 text-xs font-semibold text-blue-300 ring-1 ring-blue-500/30">
                    <Code2 size={13} aria-hidden="true" />
                    About the Developer
                  </span>

                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close about developer dialog"
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-slate-200 transition hover:bg-white/20 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Overlapping Logo + Identity */}
              <div className="relative px-6 pb-6 sm:px-7">
                <div className="-mt-12 flex flex-col items-center text-center">
                  <div className="relative h-24 w-24 overflow-hidden rounded-2xl border-4 border-white bg-[#0B1220] shadow-xl shadow-blue-950/30 ring-1 ring-blue-500/30 dark:border-[#111C2E]">
                    <Image
                      src={DEVELOPER_LOGO}
                      alt="DevCraft logo"
                      fill
                      sizes="96px"
                      unoptimized
                      className="object-cover"
                    />
                  </div>

                  <h2
                    id="about-developer-title"
                    className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white"
                  >
                    Solomon Arthur
                  </h2>
                  <p className="mt-1 text-sm font-medium text-blue-600 dark:text-blue-400">
                    Software Developer · DevCraft
                  </p>
                </div>

                {/* Details */}
                <div className="mt-6 space-y-3">
                  <div className="flex items-start gap-3.5 rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-4 dark:border-[#253247] dark:bg-[#0B1220]">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                      <GraduationCap size={19} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Basic School
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                        Mount Zion Methodist School, Yamoransa
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3.5 rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-4 dark:border-[#253247] dark:bg-[#0B1220]">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                      <Layers size={19} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Studio / Working Name
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white">
                        DevCraft
                      </p>
                    </div>
                  </div>
                </div>

                {/* Portfolio Apps */}
                <div className="mt-6">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      More apps by DevCraft
                    </h3>
                    <span className="text-xs text-slate-400 dark:text-slate-500">
                      {DEVELOPER_APPS.length} projects
                    </span>
                  </div>

                  <div className="space-y-2">
                    {DEVELOPER_APPS.map((app) => (
                      <a
                        key={app.href}
                        href={app.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`group flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 transition hover:border-blue-400 hover:bg-blue-50/50 dark:border-[#253247] dark:bg-[#0B1220] dark:hover:border-blue-500/60 dark:hover:bg-[#172A46] ${focusRing}`}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 transition group-hover:bg-blue-600 group-hover:text-white dark:bg-[#111C2E] dark:text-blue-400 dark:group-hover:bg-blue-600 dark:group-hover:text-white">
                            <Globe size={16} aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {app.name}
                            </span>
                            <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                              {app.domain}
                            </span>
                          </span>
                        </span>
                        <ExternalLink
                          size={15}
                          aria-hidden="true"
                          className="shrink-0 text-slate-400 transition group-hover:text-blue-600 dark:group-hover:text-blue-400"
                        />
                      </a>
                    ))}
                  </div>
                </div>

                {/* Footer */}
                <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-200/80 pt-5 dark:border-[#253247]">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Crafted by{" "}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      DevCraft
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className={`inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 ${focusRing}`}
                  >
                    Close
                  </button>
                </div>
              </div>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
