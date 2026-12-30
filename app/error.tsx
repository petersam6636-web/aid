"use client";

import { useEffect, useTransition } from "react";
import { ErrorState } from "@/components/ui/ErrorState";

const CHUNK_RELOAD_KEY = "buzaid_chunk_reload_attempted";

function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { name?: string; message?: string };
  const name = record.name ?? "";
  const message = record.message ?? "";
  return (
    name === "ChunkLoadError" ||
    /ChunkLoadError/i.test(message) ||
    /Failed to load chunk/i.test(message) ||
    /Loading chunk [\w-]+ failed/i.test(message)
  );
}

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const chunkError = isChunkLoadError(error);

  useEffect(() => {
    console.error("Application error boundary:", error);
    if (!chunkError || typeof window === "undefined") return;
    try {
      const lastAttempt = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0);
      if (!Number.isFinite(lastAttempt) || Date.now() - lastAttempt > 30_000) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
        window.location.reload();
      }
    } catch {
      // Ignore storage access errors
    }
  }, [chunkError, error]);

  return (
    <ErrorState
      error={error}
      showBrand
      title={chunkError ? "App updated" : "We hit a snag"}
      description={
        chunkError
          ? "A newer version of Buzaid is ready. Reload this page to load the latest files."
          : "Something didn't load properly on our side. Please try again, or head back to the home page."
      }
      onRetry={() => {
        if (chunkError && typeof window !== "undefined") {
          try {
            window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
          } catch {
            // Ignore storage access errors
          }
          window.location.reload();
          return;
        }
        startTransition(() => reset());
      }}
      retryLabel={chunkError ? "Reload page" : "Try again"}
      retrying={isPending}
      homeHref="/home"
      homeLabel="Go to home"
    />
  );
}
