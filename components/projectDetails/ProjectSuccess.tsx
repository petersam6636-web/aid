
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import {
  CheckCircle2,
  ShieldCheck,
  Store,
} from "lucide-react";

interface Props {
  businessName: string;
  loginUserId: string;
}

export default function ProjectSuccess({
  businessName,
  loginUserId,
}: Props) {
  const router = useRouter();

  useEffect(() => {
    const timeout = setTimeout(() => {
      router.replace(
        `/user?id=${encodeURIComponent(loginUserId)}`
      );
    }, 2000);

    return () => clearTimeout(timeout);
  }, [router, loginUserId]);

  return (
    <div className="mx-auto flex w-full max-w-xs flex-col items-center justify-center px-4 py-5 text-center sm:px-6 sm:py-6">

      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">

        <CheckCircle2 size={32} strokeWidth={1.6} />

      </div>

      <h2 className="text-lg font-bold text-slate-900 dark:text-white">
        Business registration submitted
      </h2>

      <p className="mx-auto mt-1.5 max-w-sm text-xs leading-5 text-slate-500 dark:text-slate-400">
        Your business details were saved successfully. Your account remains a customer while owner-role authorization is being developed.
      </p>

      <div className="mt-3 flex w-full max-w-xs items-center gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-left dark:border-blue-500/20 dark:bg-blue-500/5">

        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-blue-600 dark:bg-slate-800 dark:text-blue-300">

          <Store size={18} />

        </div>

        <div className="min-w-0 flex-1">

          <p className="text-[9px] text-slate-500 dark:text-slate-400">
            Your Business
          </p>

          <p className="truncate text-[11px] font-bold text-slate-800 dark:text-slate-100">
            {businessName}
          </p>

        </div>

      </div>

      <div className="mt-3 flex max-w-sm items-center gap-2 text-[10px] text-blue-700 dark:text-blue-300">

        <ShieldCheck size={14} />

        Business dashboard access will be enabled when authorized owner onboarding is available.

      </div>

      <p className="mt-3 text-[9px] text-slate-400">
        Redirecting you to your dashboard...
      </p>

    </div>
  );
}
