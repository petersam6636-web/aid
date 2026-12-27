"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  LogOut,
  Palette,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { ErrorBanner } from "@/components/ui/ErrorState";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import ProfileSettingsCard from "@/components/profile/ProfileSettingsCard";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1220]";

const card =
  "border border-slate-200/80 bg-white shadow-sm transition-colors duration-200 dark:border-[#253247] dark:bg-[#111C2E]";

export default function ProfilePage() {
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
        getFriendlyErrorMessage(
          error,
          "We couldn't sign you out right now. Please try again.",
          "Profile sign-out",
        ),
      );
      setIsSigningOut(false);
    }
  };

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-4 pb-28 pt-6 sm:px-6 sm:pt-10 lg:px-8">
      <header className="flex items-center gap-4 border-b border-slate-200/80 pb-6 dark:border-[#253247]">
        <Link
          href="/settings"
          aria-label="Back to settings"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:text-slate-200 dark:hover:border-blue-500/60 dark:hover:text-blue-400 ${card} ${focusRing}`}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            Profile
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Manage your appearance, business access and account session.
          </p>
        </div>
      </header>

      <div className="mt-7 space-y-6">
        <ProfileSettingsCard />

        {/* Appearance */}
        <section
          aria-labelledby="appearance-heading"
          className={`rounded-2xl p-5 sm:p-6 ${card}`}
        >
          <div className="mb-5 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
              <Palette size={18} aria-hidden="true" />
            </span>
            <div>
              <h2
                id="appearance-heading"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Appearance
              </h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                Switch between light mode, dark mode, or follow your device setting.
              </p>
            </div>
          </div>

          <ThemeSwitcher />
        </section>

        {/* Business */}
        <section
          aria-labelledby="business-owner-heading"
          className="relative overflow-hidden rounded-2xl bg-[#0B1220] p-6 text-white ring-1 ring-slate-800 sm:p-8 dark:bg-[#111C2E] dark:ring-[#253247]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-blue-600/25 blur-3xl"
          />
          <Store
            size={150}
            strokeWidth={1}
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-8 -right-4 text-white/[0.06]"
          />
          <div className="relative max-w-md">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-600/20 px-3 py-1 text-xs font-semibold text-blue-300 ring-1 ring-blue-500/30">
              <Store size={13} aria-hidden="true" />
              Buzaid for Business
            </span>
            <h2
              id="business-owner-heading"
              className="mt-3 text-xl font-bold tracking-tight sm:text-2xl"
            >
              Grow your business with Buzaid
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-300">
              Add your business details so nearby customers can discover your services and join your queues.
            </p>
            <button
              type="button"
              onClick={() => setShowBusinessDialog(true)}
              className={`mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 ${focusRing}`}
            >
              Become a business owner
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Account */}
        <section
          aria-labelledby="account-heading"
          className={`rounded-2xl p-5 sm:p-6 ${card}`}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400">
                <ShieldCheck size={18} aria-hidden="true" />
              </span>
              <div>
                <h2
                  id="account-heading"
                  className="text-base font-semibold text-slate-900 dark:text-white"
                >
                  Account session
                </h2>
                <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                  Sign out of your Buzaid account on this device.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/30 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-500/10 ${focusRing}`}
            >
              <LogOut size={16} aria-hidden="true" />
              {isSigningOut ? "Signing out..." : "Sign out"}
            </button>
          </div>

          {signOutError && (
            <ErrorBanner
              message={signOutError}
              onDismiss={() => setSignOutError("")}
              className="mt-4"
            />
          )}
        </section>
      </div>

      {showBusinessDialog && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/60 p-4 backdrop-blur-sm sm:items-center"
          onClick={closeDialog}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="become-owner-title"
            className={`w-full max-w-md rounded-2xl p-6 shadow-2xl ${card}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                <Store size={22} aria-hidden="true" />
              </span>
              <button
                type="button"
                aria-label="Close"
                onClick={closeDialog}
                className={`rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#172A46] ${focusRing}`}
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
                className={`min-h-11 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#253247] dark:text-slate-200 dark:hover:bg-[#172A46] ${focusRing}`}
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