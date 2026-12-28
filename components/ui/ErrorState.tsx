"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Home,
  LoaderCircle,
  LogOut,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  getAppErrorDetails,
  isSessionError,
  isSessionExpiredMessage,
} from "@/lib/errors";
import { dispatchSessionExpired } from "@/lib/auth/session-recovery";

type SignOutActionButtonProps = {
  label?: string;
  redirectTo?: string;
  variant?: "primary" | "secondary" | "inline";
  onSignedOut?: () => void;
  className?: string;
};

export function SignOutActionButton({
  label = "Sign out",
  redirectTo = "/register",
  variant = "primary",
  onSignedOut,
  className = "",
}: SignOutActionButtonProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => null);
      }
    } catch {
      // Proceed to login even if the remote session token is already missing/invalid.
    } finally {
      onSignedOut?.();
      router.replace(redirectTo);
      router.refresh();
    }
  };

  const variantClass =
    variant === "inline"
      ? "inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-amber-700 disabled:cursor-wait disabled:opacity-70"
      : variant === "secondary"
        ? "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46] dark:focus-visible:ring-offset-[#111C2E]"
        : "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70 dark:focus-visible:ring-offset-[#111C2E]";

  return (
    <button
      type="button"
      onClick={() => void handleSignOut()}
      disabled={signingOut}
      className={`${variantClass} ${className}`}
    >
      {signingOut ? (
        <LoaderCircle size={variant === "inline" ? 13 : 16} className="animate-spin" aria-hidden="true" />
      ) : (
        <LogOut size={variant === "inline" ? 13 : 16} aria-hidden="true" />
      )}
      {signingOut ? "Signing out..." : label}
    </button>
  );
}

type ErrorStateProps = {
  error?: unknown;
  title?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  retrying?: boolean;
  showSignOut?: boolean;
  signOutLabel?: string;
  signOutRedirectTo?: string;
  homeHref?: string;
  homeLabel?: string;
  showBack?: boolean;
  compact?: boolean;
  showBrand?: boolean;
  className?: string;
};

export function ErrorState({
  error,
  title,
  description,
  onRetry,
  retryLabel = "Try again",
  retrying = false,
  showSignOut,
  signOutLabel = "Sign out & log in again",
  signOutRedirectTo = "/register",
  homeHref = "/home",
  homeLabel = "Go to home",
  showBack = false,
  compact = false,
  showBrand = false,
  className = "",
}: ErrorStateProps) {
  const details = error !== undefined ? getAppErrorDetails(error) : null;
  const sessionExpired = Boolean(
    showSignOut ||
      details?.isSessionError ||
      isSessionError(error) ||
      isSessionExpiredMessage(description),
  );
  const isNetworkError = details?.kind === "network";

  useEffect(() => {
    if (sessionExpired) {
      dispatchSessionExpired();
    }
  }, [sessionExpired]);

  const resolvedTitle = sessionExpired
    ? "Session expired"
    : title || details?.title || "Something went wrong";
  const resolvedDescription = sessionExpired
    ? "Your session has expired or is no longer valid. Please sign out and log in again to continue."
    : description ||
      details?.message ||
      "We ran into an unexpected problem while loading this page. Please try again, and if it keeps happening, come back in a moment.";

  const hasPrimarySignOut = sessionExpired;
  const hasPrimaryRetry = Boolean(onRetry) && !hasPrimarySignOut;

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

        <div
          className={`mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border ${
            sessionExpired
              ? "border-amber-100 bg-amber-50 text-amber-600 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400"
              : "border-red-100 bg-red-50 text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400"
          }`}
        >
          {sessionExpired ? (
            <ShieldAlert size={30} strokeWidth={1.9} aria-hidden="true" />
          ) : isNetworkError ? (
            <WifiOff size={30} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <AlertCircle size={30} strokeWidth={1.9} aria-hidden="true" />
          )}
        </div>

        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
          {resolvedTitle}
        </h1>
        <p className="mx-auto mt-2.5 max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-400">
          {resolvedDescription}
        </p>

        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:justify-center">
          {sessionExpired && (
            <SignOutActionButton
              label={signOutLabel}
              redirectTo={signOutRedirectTo}
              variant="primary"
            />
          )}

          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-70 dark:focus-visible:ring-offset-[#111C2E] ${
                hasPrimaryRetry
                  ? "bg-blue-600 text-white hover:bg-blue-700"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46]"
              }`}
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

          {homeHref && !sessionExpired && (
            <Link
              href={homeHref}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E] ${
                hasPrimaryRetry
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
  error?: unknown;
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  showSignOut?: boolean;
  signOutLabel?: string;
  signOutRedirectTo?: string;
  onDismiss?: () => void;
  className?: string;
};

export function ErrorBanner({
  error,
  title,
  message,
  onRetry,
  retryLabel = "Try again",
  showSignOut,
  signOutLabel = "Sign out",
  signOutRedirectTo = "/register",
  onDismiss,
  className = "",
}: ErrorBannerProps) {
  const sessionExpired = Boolean(
    showSignOut || isSessionError(error) || isSessionExpiredMessage(message),
  );

  useEffect(() => {
    if (sessionExpired) {
      dispatchSessionExpired();
    }
  }, [sessionExpired]);

  const safeMessage =
    error !== undefined
      ? getAppErrorDetails(error, message).message
      : isSessionExpiredMessage(message)
        ? "Your session has expired or is no longer valid. Please sign out and log in again to continue."
        : message;
  const resolvedTitle =
    title || (sessionExpired ? "Session expired" : undefined);

  return (
    <div
      role="alert"
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${
        sessionExpired
          ? "border-amber-200 bg-amber-50/90 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200"
          : "border-red-200 bg-red-50/90 text-red-800 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-200"
      } ${className}`}
    >
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center ${
          sessionExpired
            ? "text-amber-600 dark:text-amber-400"
            : "text-red-600 dark:text-red-400"
        }`}
      >
        {sessionExpired ? (
          <ShieldAlert size={18} aria-hidden="true" />
        ) : (
          <AlertCircle size={18} aria-hidden="true" />
        )}
      </span>
      <div className="min-w-0 flex-1 text-sm leading-5">
        {resolvedTitle && (
          <p
            className={`font-semibold ${
              sessionExpired
                ? "text-amber-950 dark:text-amber-100"
                : "text-red-900 dark:text-red-100"
            }`}
          >
            {resolvedTitle}
          </p>
        )}
        <p className={resolvedTitle ? "mt-0.5" : ""}>{safeMessage}</p>
        {(sessionExpired || onRetry) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
            {sessionExpired && (
              <SignOutActionButton
                label={signOutLabel}
                redirectTo={signOutRedirectTo}
                variant="inline"
              />
            )}
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-2 transition-colors ${
                  sessionExpired
                    ? "text-amber-800 hover:text-amber-950 dark:text-amber-200 dark:hover:text-amber-50"
                    : "text-red-700 hover:text-red-900 dark:text-red-300 dark:hover:text-red-100"
                }`}
              >
                <RefreshCw size={12} aria-hidden="true" />
                {retryLabel}
              </button>
            )}
          </div>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
            sessionExpired
              ? "text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-500/20"
              : "text-red-600 hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-500/20"
          }`}
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
