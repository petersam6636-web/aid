"use client";

import dynamic from "next/dynamic";

const Turnstile = dynamic(
  () => import("@marsidev/react-turnstile").then((module) => module.Turnstile),
  {
    ssr: false,
    loading: () => (
      <div
        className="flex min-h-[65px] items-center text-xs text-slate-500 dark:text-slate-400"
        role="status"
      >
        Loading security check...
      </div>
    ),
  },
);

export default function AuthCaptcha({
  siteKey,
  widgetKey,
  onSuccess,
  onExpire,
  onError,
}: {
  siteKey: string;
  widgetKey: number;
  onSuccess: (token: string) => void;
  onExpire: () => void;
  onError: () => void;
}) {
  return (
    <Turnstile
      key={widgetKey}
      siteKey={siteKey}
      options={{ action: "buzaid_auth" }}
      onSuccess={onSuccess}
      onExpire={onExpire}
      onError={onError}
    />
  );
}
