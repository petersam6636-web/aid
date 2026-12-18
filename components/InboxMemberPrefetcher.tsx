"use client";

import { useEffect, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { prefetchLinkedMembers } from "@/lib/chat/linked-members";

export default function InboxMemberPrefetcher() {
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    let active = true;
    let timer: number | null = null;

    const schedulePrefetch = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void prefetchLinkedMembers(supabase).catch((error: unknown) => {
          if (active) {
            console.error("Could not prefetch inbox members:", error);
          }
        });
      }, 300);
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        schedulePrefetch();
      }
    });

    schedulePrefetch();

    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
      subscription.unsubscribe();
    };
  }, [supabase]);

  return null;
}
