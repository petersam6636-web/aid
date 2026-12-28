"use client";

import { useEffect, useTransition } from "react";
import { ErrorState } from "@/components/ui/ErrorState";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    console.error("Application error boundary:", error);
  }, [error]);

  return (
    <ErrorState
      error={error}
      showBrand
      title="We hit a snag"
      description="Something didn't load properly on our side. Please try again, or head back to the home page."
      onRetry={() => startTransition(() => reset())}
      retryLabel="Try again"
      retrying={isPending}
      homeHref="/home"
      homeLabel="Go to home"
    />
  );
}
