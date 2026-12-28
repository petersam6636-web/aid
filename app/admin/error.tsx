"use client";

import { useEffect, useTransition } from "react";
import { ErrorState } from "@/components/ui/ErrorState";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    console.error("Admin dashboard error boundary:", error);
  }, [error]);

  return (
    <ErrorState
      error={error}
      showBrand
      title="Admin view couldn't load"
      description="Something went wrong while loading this dashboard. Please try again, or return to the home page."
      onRetry={() => startTransition(() => reset())}
      retryLabel="Reload dashboard"
      retrying={isPending}
      homeHref="/home"
      homeLabel="Go to home"
    />
  );
}
