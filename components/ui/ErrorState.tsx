"use client";

import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Home,
  LoaderCircle,
  RefreshCw,
  X,
} from "lucide-react";

type ErrorStateProps = {
  title?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  retrying?: boolean;
  homeHref?: string;
  homeLabel?: string;
  showBack?: boolean;
  compact?: boolean;
  showBrand?: boolean;
  className?: string;
};

export function ErrorState({
  title = "Something went wrong",
  description = "We ran into an unexpected problem while loading this page. Please try again, and if it keeps happening, come back in a moment.",
  onRetry,
  retryLabel = "Try again",
  retrying = false,
  homeHref = "/home",
  homeLabel = "Go to home",
  showBack = false,
  compact = false,
  showBrand = false,
  className = "",
}: ErrorStateProps) {
  return (
    <main
      className={`flex w-full items-center justify-center bg-[#F8FAFC] px-4 py-12 dark:bg-[#0B1220] sm:px-6 ${
        compact ? "min-h-[55vh]" : "min-h-[calc(100dvh-72px)]"
      } ${className}`}
    >
      <section
        role="alert"
        aria-live="assertive"
        className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-7 text-center shadow-sm dark:border-[#253247] dark:bg-[#111C2E] sm:p-9"
      >
        {showBrand && (
          <div className="mb-6 flex justify-center">
            <span className="inline-flex items-center gap-2.5">
              <Image
                src="/logo.png"
                alt="Buzaid"
                width={32}
                height={32}
                className="h-8 w-8 rounded-lg object-contain"
              />
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Buzaid
              </span>
            </span>
          </div>
        )}

        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-red-100 bg-red-50 text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
          <AlertCircle size={30} strokeWidth={1.9} aria-hidden="true" />
        </div>

        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          {title}
        </h1>
        <p className="mx-auto mt-2.5 max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-400">
          {description}
        </p>

        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70 dark:focus-visible:ring-offset-[#111C2E]"
            >
              {retrying ? (
                <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={16} aria-hidden="true" />
              )}
              {retrying ? "Retrying..." : retryLabel}
            </button>
          )}

          {showBack && (
            <button
              type="button"
              onClick={() => window.history.back()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46] dark:focus-visible:ring-offset-[#111C2E]"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Go back
            </button>
          )}

          {homeHref && (
            <Link
              href={homeHref}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E] ${
                onRetry
                  ? "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46]"
                  : "bg-blue-600 text-white hover:bg-blue-700"
              }`}
            >
              <Home size={16} aria-hidden="true" />
              {homeLabel}
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}

type ErrorBannerProps = {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  onDismiss?: () => void;
  className?: string;
};

export function ErrorBanner({
  title,
  message,
  onRetry,
  retryLabel = "Try again",
  onDismiss,
  className = "",
}: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 text-red-800 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-200 ${className}`}
    >
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-red-600 dark:text-red-400">
        <AlertCircle size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 text-sm leading-5">
        {title && (
          <p className="font-semibold text-red-900 dark:text-red-100">{title}</p>
        )}
        <p className={title ? "mt-0.5" : ""}>{message}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 underline underline-offset-2 transition-colors hover:text-red-900 dark:text-red-300 dark:hover:text-red-100"
          >
            <RefreshCw size={12} aria-hidden="true" />
            {retryLabel}
          </button>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-red-600 transition-colors hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-500/20"
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
