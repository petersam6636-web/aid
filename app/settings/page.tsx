import Link from "next/link";
import { ChevronRight, KeyRound, Moon, Sun, UserRound } from "lucide-react";
import CustomerAuthGate from "@/components/customer/CustomerAuthGate";
import ChatPreferencesSettings from "@/components/chat/ChatPreferencesSettings";
import EnableNotifications from "@/components/EnableNotifications";
import PWAInstallCard from "@/components/pwa/PWAInstallCard";
import ProfileSettingsCard from "@/components/profile/ProfileSettingsCard";
import AiSearchToggleRow from "@/components/search/AiSearchToggleRow";
import { AboutDeveloperCard } from "@/components/shared/AboutDeveloperModal";

// Cuts two half circles out of the card so it looks like a queue ticket.
const notches =
  "radial-gradient(circle 11px at calc(5.5rem - 1px) 0, transparent 98%, #000), radial-gradient(circle 11px at calc(5.5rem - 1px) 100%, transparent 98%, #000)";

const ticketMask = {
  maskImage: notches,
  WebkitMaskImage: notches,
  maskSize: "100% 51%",
  WebkitMaskSize: "100% 51%",
  maskPosition: "top, bottom",
  WebkitMaskPosition: "top, bottom",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
};

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500";

export default function CustomerSettingsPage() {
  return (
    <CustomerAuthGate nextPath="/settings">
      <main className="mx-auto min-h-[calc(100dvh-120px)] w-full max-w-5xl px-4 pb-32 pt-8 sm:px-6 sm:pt-12 lg:px-8">
        <header>
          <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 transition-colors duration-300 dark:text-white sm:text-5xl">
            Settings
          </h1>
          <p className="mt-2 text-base text-slate-600 transition-colors duration-300 dark:text-slate-400">
            Manage your queue details and account preferences.
          </p>
        </header>

        <div className="mt-8">
          <ProfileSettingsCard />
        </div>

        {/* Main card: queue codes */}
        <Link
          href="/settings/queue-codes"
          className={`group mt-6 block rounded-3xl ${focusRing}`}
        >
          <div
            style={ticketMask}
            className="flex min-h-[9rem] overflow-hidden rounded-3xl bg-blue-600 text-white transition-colors duration-300 group-hover:bg-blue-700 dark:bg-blue-700 dark:group-hover:bg-blue-600"
          >
            <span className="flex w-[5.5rem] shrink-0 items-center justify-center border-r-2 border-dashed border-white/40">
              <KeyRound
                size={32}
                aria-hidden="true"
                className="transition-transform duration-300 group-hover:-rotate-12 motion-reduce:transition-none"
              />
            </span>

            <span className="flex min-w-0 flex-1 items-center justify-between gap-4 p-5 sm:p-7">
              <span className="min-w-0">
                <span className="block text-xl font-bold sm:text-2xl">
                  Queue codes
                </span>
                <span className="mt-1.5 block text-sm text-blue-100">
                  Find and copy codes for queues you have joined.
                </span>
              </span>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-blue-700 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none">
                <ChevronRight size={20} aria-hidden="true" />
              </span>
            </span>
          </div>
        </Link>

        <div className="mt-6">
          <ChatPreferencesSettings />
          <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#111C2E] sm:p-5">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Push notifications
            </p>
            <p className="mt-1 mb-3 text-sm text-slate-500 dark:text-slate-400">
              Receive device alerts for new chat and announcement messages.
            </p>
            <EnableNotifications />
          </div>
          <AiSearchToggleRow />
          <div className="mt-3">
            <PWAInstallCard />
          </div>
        </div>

        {/* Profile and theme */}
        <Link
          href="/profile"
          className={`group mt-6 flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 transition-colors duration-300 hover:border-blue-400 hover:bg-blue-50/50 dark:border-slate-700 dark:bg-[#111C2E] dark:hover:border-blue-500/60 dark:hover:bg-[#172A46] sm:p-6 ${focusRing}`}
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
            <UserRound size={22} aria-hidden="true" />
          </span>

          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold text-slate-900 dark:text-white">
              Profile and appearance
            </span>
            <span className="mt-1 block text-sm text-slate-500 dark:text-slate-400">
              Manage your theme preference and account profile.
            </span>
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Sun size={14} aria-hidden="true" className="dark:hidden" />
              <Moon size={14} aria-hidden="true" className="hidden dark:block" />
              <span className="dark:hidden">Light mode on</span>
              <span className="hidden dark:inline">Dark mode on</span>
            </span>
          </span>

          <ChevronRight
            size={20}
            aria-hidden="true"
            className="shrink-0 text-slate-400 transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none"
          />
        </Link>

        <div className="mt-6">
          <AboutDeveloperCard />
        </div>
      </main>
    </CustomerAuthGate>
  );
}