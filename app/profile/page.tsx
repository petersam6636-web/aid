"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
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

const themeOptions: {
  value: ThemePreference;
  label: string;
  icon: typeof Sun;
}[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "Auto", icon: Monitor },
  { value: "dark", label: "Dark", icon: Moon },
];

export default function ProfilePage() {
  const { theme, setTheme } = useApp();
  const router = useRouter();
  const [showBusinessDialog, setShowBusinessDialog] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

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
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col px-5 pb-28 pt-12">
      <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
        Profile
      </h1>

      <section
        aria-labelledby="appearance-heading"
        className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#111C2E]"
      >
        <h2
          id="appearance-heading"
          className="text-base font-semibold text-slate-900 dark:text-slate-100"
        >
          Appearance
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Choose light or dark mode, or follow your device setting.
        </p>

        <div
          className="mt-5 grid grid-cols-3 gap-2"
          role="group"
          aria-label="Theme preference"
        >
          {themeOptions.map(({ value, label, icon: Icon }) => {
            const isSelected = theme === value;

            return (
              <button
                key={value}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setTheme(value)}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  isSelected
                    ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-200"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
      </section>

      <section
        aria-labelledby="business-owner-heading"
        className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#111C2E]"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
            <Store size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="business-owner-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Grow your business with Buzaid
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Add your business details so nearby customers can find your services.
            </p>
            <button
              type="button"
              onClick={() => setShowBusinessDialog(true)}
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E]"
            >
              Become a business owner
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="account-session-heading"
        className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#111C2E]"
      >
        <h2
          id="account-session-heading"
          className="text-base font-semibold text-slate-900 dark:text-slate-100"
        >
          Account
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Sign out of your Buzaid account on this device.
        </p>

        {signOutError && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300"
          >
            Could not sign out: {signOutError}
          </p>
        )}

        <button
          type="button"
          onClick={handleSignOut}
          disabled={isSigningOut}
          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <LogOut size={16} />
          {isSigningOut ? "Signing out..." : "Sign out"}
        </button>
      </section>

      {showBusinessDialog && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
          onClick={() => setShowBusinessDialog(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="become-owner-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#111C2E]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <Store size={21} />
              </span>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowBusinessDialog(false)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <h2
              id="become-owner-title"
              className="mt-4 text-lg font-bold text-slate-900 dark:text-white"
            >
              Add your business
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
              Tell us about your business, location, and working hours to help customers discover you.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowBusinessDialog(false)}
                className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Not now
              </button>
              <button
                type="button"
                onClick={() => router.push("/settings/register")}
                className="min-h-10 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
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
