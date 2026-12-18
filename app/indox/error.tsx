"use client";

import { useTransition } from "react";
import { AlertCircle, LoaderCircle, RefreshCw } from "lucide-react";

export default function InboxError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  return (
    <main className="flex min-h-[calc(100dvh-72px)] items-center justify-center bg-slate-50 px-6 py-12 dark:bg-[#0B1220]">
      <section
        role="alert"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-[#253247] dark:bg-[#111C2E]"
      >
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400">
          <AlertCircle size={28} aria-hidden="true" />
        </div>

        <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
          This page couldn&apos;t load
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
          A server error occurred. Please try reloading the page.
        </p>

        <button
          type="button"
          onClick={() => startTransition(() => reset())}
          disabled={isPending}
          className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-wait disabled:opacity-70"
        >
          {isPending ? (
            <LoaderCircle size={17} className="animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw size={17} aria-hidden="true" />
          )}
          {isPending ? "Reloading..." : "Reload page"}
        </button>
      </section>
    </main>
  );
}
