"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LogOut,
  Monitor,
  Moon,
  Store,
  Sun,
  X,
} from "lucide-react";
import { useApp } from "@/lib/useApp";
import type { ThemePreference } from "@/lib/appContext";
import { createClient } from "@/lib/supabase/client";
import EnableNotifications from "@/components/EnableNotifications";

const themeOptions: {
  value: ThemePreference;
  label: string;
  icon: typeof Sun;
}[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "Auto", icon: Monitor },
  { value: "dark", label: "Dark", icon: Moon },
];

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1220]";

const card =
  "border border-slate-200 bg-white transition-colors duration-300 dark:border-slate-700 dark:bg-[#111C2E]";

// Small picture of a screen. It keeps its own colors in both themes.
function MiniScreen({ dark }: { dark: boolean }) {
  const line = dark ? "bg-slate-600" : "bg-slate-300";

  return (
    <span
      className={`absolute inset-0 flex flex-col gap-1.5 p-2 sm:p-3 ${
        dark ? "bg-[#0B1220]" : "bg-slate-100"
      }`}
    >
      <span className={`h-1.5 w-1/2 rounded-full ${line}`} />
      <span
        className={`flex flex-1 flex-col gap-1.5 rounded-lg p-2 ${
          dark ? "bg-[#1B2A44]" : "bg-white"
        }`}
      >
        <span className="h-1.5 w-3/4 rounded-full bg-blue-500" />
        <span className={`h-1.5 w-1/2 rounded-full ${line}`} />
      </span>
    </span>
  );
}

export default function ProfilePage() {
  const { theme, setTheme } = useApp();
  const router = useRouter();
  const [showBusinessDialog, setShowBusinessDialog] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  const closeDialog = () => setShowBusinessDialog(false);

  // Close the popup with the Escape key.
  useEffect(() => {
    if (!showBusinessDialog) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowBusinessDialog(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showBusinessDialog]);

  const handleSignOut = async () => {
    if (isSigningOut) return;

    setIsSigningOut(true);
    setSignOutError("");

    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;

      router.replace("/register");
      router.refresh();
    } catch (error) {
      setSignOutError(
        error instanceof Error ? error.message : "The sign-out request failed.",
      );
      setIsSigningOut(false);
    }
  };

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl px-5 pb-28 pt-6 sm:px-6 sm:pt-10 lg:px-8">
      <header className="flex items-center gap-4">
        <Link
          href="/settings"
          aria-label="Back to settings"
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-700 hover:border-blue-400 dark:text-slate-200 ${card} ${focusRing}`}
        >
          <ArrowLeft size={19} aria-hidden="true" />
        </Link>
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Profile
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Your theme, business and account.
          </p>
        </div>
      </header>

      {/* Appearance */}
      <section aria-labelledby="appearance-heading" className="mt-10">
        <h2 id="appearance-heading" className="text-lg font-bold text-slate-900 dark:text-white">
          Appearance
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Choose light or dark mode, or follow your device setting.
        </p>

        <div className="mt-4 grid grid-cols-3 gap-3" role="group" aria-label="Theme preference">
          {themeOptions.map(({ value, label, icon: Icon }) => {
            const isSelected = theme === value;

            return (
              <button
                key={value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setTheme(value)}
                className={`relative rounded-2xl border-2 bg-white p-1.5 transition-colors dark:bg-[#111C2E] ${focusRing} ${
                  isSelected
                    ? "border-blue-600 dark:border-blue-400"
                    : "border-slate-200 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-500"
                }`}
              >
                <span aria-hidden="true" className="relative block aspect-[4/3] overflow-hidden rounded-xl">
                  <MiniScreen dark={value === "dark"} />
                  {value === "system" && (
                    <span
                      className="absolute inset-0"
                      style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }}
                    >
                      <MiniScreen dark />
                    </span>
                  )}
                </span>

                <span className="flex items-center justify-center gap-1.5 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                  <Icon size={15} aria-hidden="true" />
                  {label}
                </span>

                {isSelected && (
                  <span className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-white">
                    <Check size={14} strokeWidth={3} aria-hidden="true" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Business */}
      <section
        aria-labelledby="business-owner-heading"
        className="relative mt-10 overflow-hidden rounded-3xl bg-blue-600 p-6 text-white sm:p-8"
      >
        <Store
          size={170}
          strokeWidth={1}
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-8 -right-6 text-white/10"
        />
        <div className="relative max-w-sm">
          <h2 id="business-owner-heading" className="text-2xl font-bold tracking-tight">
            Grow your business with Buzaid
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            Add your business details so nearby customers can find your services.
          </p>
          <button
            type="button"
            onClick={() => setShowBusinessDialog(true)}
            className={`mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-slate-900 transition-colors hover:bg-blue-100 ${focusRing}`}
          >
            Become a business owner
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Notifications */}
      <section aria-labelledby="notifications-heading" className="mt-10">
        <h2
          id="notifications-heading"
          className="text-lg font-bold text-slate-900 dark:text-white"
        >
          Push notifications
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Receive a device notification for new chat and announcement messages.
        </p>
        <div className={`mt-3 rounded-2xl p-5 ${card}`}>
          <EnableNotifications />
        </div>
      </section>

      {/* Account */}
      <section aria-labelledby="account-heading" className="mt-10">
        <h2 id="account-heading" className="text-lg font-bold text-slate-900 dark:text-white">
          Account
        </h2>

        <div className={`mt-3 flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between ${card}`}>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Sign out of your Buzaid account on this device.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-red-200 px-5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/40 dark:text-red-300 dark:hover:bg-red-500/10 ${focusRing}`}
          >
            <LogOut size={16} aria-hidden="true" />
            {isSigningOut ? "Signing out..." : "Sign out"}
          </button>
        </div>

        {signOutError && (
          <p
            role="alert"
            className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300"
          >
            Could not sign out: {signOutError}
          </p>
        )}
      </section>

      {showBusinessDialog && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/60 p-4 backdrop-blur-sm sm:items-center"
          onClick={closeDialog}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="become-owner-title"
            className={`w-full max-w-md rounded-3xl p-6 shadow-2xl ${card}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                <Store size={22} aria-hidden="true" />
              </span>
              <button
                type="button"
                aria-label="Close"
                onClick={closeDialog}
                className={`rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 ${focusRing}`}
              >
                <X size={18} />
              </button>
            </div>

            <h2 id="become-owner-title" className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
              Add your business
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
              Tell us about your business, location, and working hours to help customers discover you.
            </p>

            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={closeDialog}
                className={`min-h-11 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 ${focusRing}`}
              >
                Not now
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => router.push("/settings/register")}
                className={`min-h-11 rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 ${focusRing}`}
              >
                Continue
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}