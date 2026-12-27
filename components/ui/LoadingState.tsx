import Image from "next/image";

type LoadingStateVariant = "fullscreen" | "section" | "inline";

type LoadingStateProps = {
  label?: string;
  description?: string;
  variant?: LoadingStateVariant;
  className?: string;
};

export default function LoadingState({
  label = "Loading…",
  description,
  variant = "fullscreen",
  className = "",
}: LoadingStateProps) {
  if (variant === "inline") {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`inline-flex items-center gap-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 ${className}`}
      >
        <span
          aria-hidden="true"
          className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-blue-600/25 border-t-blue-600 dark:border-blue-400/25 dark:border-t-blue-400 motion-reduce:animate-none"
        />
        <span>{label}</span>
      </div>
    );
  }

  const containerClass =
    variant === "fullscreen"
      ? "flex min-h-[calc(100dvh-5rem)] w-full items-center justify-center bg-[#F8FAFC] px-4 py-12 dark:bg-[#0B1220]"
      : "flex min-h-60 w-full items-center justify-center px-4 py-10";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`${containerClass} ${className}`}
    >
      <div className="flex max-w-xs flex-col items-center text-center">
        {/* Brand mark with crisp electric blue orbital ring */}
        <div className="relative flex h-20 w-20 items-center justify-center">
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-[3px] border-blue-100 dark:border-[#1E293B]"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 animate-spin rounded-full border-[3px] border-transparent border-t-blue-600 border-r-blue-500/60 dark:border-t-blue-500 dark:border-r-blue-400/60 motion-reduce:animate-none"
          />
          <span className="flex h-13 w-13 items-center justify-center overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-sm dark:border-[#253247] dark:bg-[#111C2E]">
            <Image
              src="/logo.png"
              alt=""
              width={40}
              height={40}
              priority
              className="h-full w-full rounded-xl object-contain"
            />
          </span>
        </div>

        <p className="mt-5 text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
          {label}
        </p>

        {description ? (
          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
            {description}
          </p>
        ) : null}

        <div
          aria-hidden="true"
          className="mt-3 flex items-center gap-1.5"
        >
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600 [animation-delay:0ms] dark:bg-blue-400 motion-reduce:animate-none" />
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600 [animation-delay:180ms] dark:bg-blue-400 motion-reduce:animate-none" />
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600 [animation-delay:360ms] dark:bg-blue-400 motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}
