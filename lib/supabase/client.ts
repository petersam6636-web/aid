
import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types";
import {
  createFallbackSupabaseClient,
  hasSupabaseConfig,
} from "./fallback";

export function createClient() {
  if (!hasSupabaseConfig()) {
    return createFallbackSupabaseClient();
  }

  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  );
}
