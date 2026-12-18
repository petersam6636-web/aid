import Link from "next/link";
import { ArrowRight, KeyRound, UserRound } from "lucide-react";
import CustomerAuthGate from "@/components/customer/CustomerAuthGate";
import ChatPreferencesSettings from "@/components/chat/ChatPreferencesSettings";

const settingsLinks = [
  {
    href: "/settings/queue-codes",
    title: "Queue codes",
    description: "Find and copy codes for queues you have joined.",
    icon: KeyRound,
  },
  {
    href: "/profile",
    title: "Profile and appearance",
    description: "Manage your theme preference and account profile.",
    icon: UserRound,
  },
];

export default function CustomerSettingsPage() {
  return (
    <CustomerAuthGate nextPath="/settings">
      <main className="mx-auto min-h-[calc(100dvh-120px)] w-full max-w-3xl px-4 pb-32 pt-6 sm:px-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          Settings
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage your queue details and account preferences.
        </p>

        <ChatPreferencesSettings />

        <div className="mt-6 space-y-3">
          {settingsLinks.map(({ href, title, description, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-blue-300 hover:bg-blue-50/50 dark:border-slate-700 dark:bg-[#111C2E] dark:hover:border-blue-500/50 dark:hover:bg-[#172A46] sm:p-5"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <Icon size={20} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-slate-900 dark:text-white">
                  {title}
                </span>
                <span className="mt-1 block text-sm text-slate-500 dark:text-slate-400">
                  {description}
                </span>
              </span>
              <ArrowRight
                size={18}
                className="shrink-0 text-slate-400"
                aria-hidden="true"
              />
            </Link>
          ))}
        </div>
      </main>
    </CustomerAuthGate>
  );
}
