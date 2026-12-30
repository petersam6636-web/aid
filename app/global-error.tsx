"use client";

import Link from "next/link";
import { useEffect, useTransition } from "react";
import { isSessionError } from "@/lib/errors";

function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { name?: string; message?: string };
  const name = record.name ?? "";
  const message = record.message ?? "";
  return (
    name === "ChunkLoadError" ||
    /ChunkLoadError/i.test(message) ||
    /Failed to load chunk/i.test(message) ||
    /Loading chunk [\w-]+ failed/i.test(message)
  );
}

const CHUNK_RELOAD_KEY = "buzaid_chunk_reload_attempted";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const sessionExpired = isSessionError(error);
  const chunkError = isChunkLoadError(error);

  useEffect(() => {
    console.error("Global error boundary:", error);
    if (!chunkError || typeof window === "undefined") return;
    try {
      const lastAttempt = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0);
      if (!Number.isFinite(lastAttempt) || Date.now() - lastAttempt > 30_000) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
        window.location.reload();
      }
    } catch {
      // Ignore storage access errors
    }
  }, [chunkError, error]);

  const handlePrimaryAction = () => {
    if (chunkError && typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {
        // Ignore storage access errors
      }
      window.location.reload();
      return;
    }
    startTransition(() => reset());
  };

  return (
    <html lang="en">
      <body className="m-0 min-h-screen bg-[#F8FAFC] font-sans text-[#0F172A] antialiased dark:bg-[#0B1220] dark:text-[#F8FAFC]">
        <main className="flex min-h-screen w-full items-center justify-center px-4 py-12 sm:px-6">
          <section
            role="alert"
            aria-live="assertive"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-[#253247] dark:bg-[#111C2E]"
          >
            <div className="mb-5 flex justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.png"
                alt="Buzaid"
                className="h-10 w-10 rounded-xl object-contain"
              />
            </div>

            <div
              className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl ${
                sessionExpired || chunkError
                  ? "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400"
                  : "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400"
              }`}
            >
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>

            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
              {sessionExpired
                ? "Session expired"
                : chunkError
                  ? "App updated"
                  : "Something went wrong"}
            </h1>
            <p className="mt-2.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
              {sessionExpired
                ? "Your session has expired or is no longer valid. Please sign in again to continue."
                : chunkError
                  ? "A newer version of Buzaid is ready. Reload this page to load the latest files."
                  : "Buzaid ran into an unexpected issue. Please refresh the page or try again in a moment."}
            </p>

            <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              {sessionExpired ? (
                <Link
                  href="/register"
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
                >
                  Go to sign in
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={handlePrimaryAction}
                  disabled={isPending}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-wait disabled:opacity-70"
                >
                  {isPending
                    ? "Reloading..."
                    : chunkError
                      ? "Reload page"
                      : "Try again"}
                </button>
              )}
              <Link
                href="/home"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46]"
              >
                Go to home
              </Link>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
