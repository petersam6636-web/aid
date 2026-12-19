"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { LockKeyhole, LoaderCircle } from "lucide-react";
import { useApp } from "@/lib/useApp";

export default function CustomerAuthGate({
  children,
  nextPath,
}: {
  children: ReactNode;
  nextPath: string;
}) {
  const { userId, authReady } = useApp();

  if (authReady && userId) return children;

  return (
    <main className="flex min-h-[calc(100dvh-120px)] w-full items-center justify-center px-4 py-10">
      <section
        className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm dark:border-slate-700 dark:bg-[#111C2E] sm:p-9"
        aria-live="polite"
      >
        {!authReady ? (
          <>
            <LoaderCircle
              className="mx-auto animate-spin text-blue-600 dark:text-blue-400"
              size={32}
              aria-hidden="true"
            />
            <h1 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
              Checking your sign-in
            </h1>
          </>
        ) : (
          <>
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              <LockKeyhole size={25} aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
              You are not logged in
            </h1>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
              Log in or create an account to access your settings.
            </p>
            <Link
              href={`/register?next=${encodeURIComponent(nextPath)}`}
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Log in or create an account
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
