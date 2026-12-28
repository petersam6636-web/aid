"use client";

import { useEffect, useTransition } from "react";
import { ErrorState } from "@/components/ui/ErrorState";

export default function UserWorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    console.error("Business workspace error boundary:", error);
  }, [error]);

  return (
    <ErrorState
      error={error}
      compact
      title="Unable to load your workspace"
      description="We ran into an unexpected problem loading this section. Please try again in a moment."
      onRetry={() => startTransition(() => reset())}
      retryLabel="Try again"
      retrying={isPending}
      homeHref="/user"
      homeLabel="Dashboard"
    />
  );
}
