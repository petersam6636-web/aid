import Image from "next/image";
import Link from "next/link";
import { Compass, Home } from "lucide-react";

export default function NotFound() {
  return (
    <main className="flex min-h-[calc(100dvh-72px)] w-full items-center justify-center bg-[#F8FAFC] px-4 py-12 dark:bg-[#0B1220] sm:px-6">
      <section className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-7 text-center shadow-sm dark:border-[#253247] dark:bg-[#111C2E] sm:p-9">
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

        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-100 bg-blue-50 text-blue-600 dark:border-blue-500/20 dark:bg-blue-500/15 dark:text-blue-400">
          <Compass size={30} strokeWidth={1.9} aria-hidden="true" />
        </div>

        <p className="text-xs font-semibold uppercase tracking-widest text-blue-600 dark:text-blue-400">
          Page not found
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          We couldn&apos;t find that page
        </h1>
        <p className="mx-auto mt-2.5 max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-400">
          The page you&apos;re looking for may have moved, been removed, or the
          link might be incorrect.
        </p>

        <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link
            href="/home"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E]"
          >
            <Home size={16} aria-hidden="true" />
            Go to home
          </Link>
        </div>
      </section>
    </main>
  );
}
