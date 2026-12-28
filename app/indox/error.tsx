"use client";

import { useEffect, useTransition } from "react";
import { ErrorState } from "@/components/ui/ErrorState";

export default function InboxError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    console.error("Inbox error boundary:", error);
  }, [error]);

  return (
    <ErrorState
      error={error}
      title="Messages couldn't load"
      description="We had trouble opening your inbox right now. Please try again in a moment."
      onRetry={() => startTransition(() => reset())}
      retryLabel="Reload messages"
      retrying={isPending}
      homeHref="/home"
      homeLabel="Go to home"
    />
  );
}
