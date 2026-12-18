"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { LockKeyhole, LoaderCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type AccessState = "checking" | "allowed" | "denied" | "error";

export default function CustomerAuthGate({
  children,
  nextPath,
}: {
  children: ReactNode;
  nextPath: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [access, setAccess] = useState<AccessState>("checking");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const checkAccess = useCallback(async () => {
    setAccess("checking");
    setErrorMessage(null);
    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        setAccess("denied");
        return;
      }

      const { data: userData, error: userError } =
        await supabase.auth.getUser();
      if (userError) throw userError;
      setAccess(userData.user ? "allowed" : "denied");
    } catch (accessError) {
      console.error("Could not verify customer access:", accessError);
      setErrorMessage(
        accessError instanceof Error
          ? accessError.message
          : "Your account could not be verified.",
      );
      setAccess("error");
    }
  }, [supabase]);

  useEffect(() => {
    void checkAccess();
  }, [checkAccess]);

  if (access === "allowed") return children;

  return (
    <main className="flex min-h-[calc(100dvh-120px)] w-full items-center justify-center px-4 py-10">
      <section
        className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm dark:border-slate-700 dark:bg-[#111C2E] sm:p-9"
        aria-live="polite"
      >
        {access === "checking" ? (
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
              {errorMessage ??
                "Log in or create an account to access your settings."}
            </p>
            {access === "error" ? (
              <button
                type="button"
                onClick={() => void checkAccess()}
                className="mt-5 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Try again
              </button>
            ) : (
              <Link
                href={`/register?next=${encodeURIComponent(nextPath)}`}
                className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Log in or create an account
              </Link>
            )}
          </>
        )}
      </section>
    </main>
  );
}
