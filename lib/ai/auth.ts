import "server-only";

import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database, ProjectRow, RolesRow } from "@/types";
import { createClient } from "@/lib/supabase/server";

export type AuthorizedBusinessContext = {
  supabase: SupabaseClient<Database>;
  user: User;
  role: Pick<RolesRow, "role" | "user_name" | "phone_number">;
  project: ProjectRow;
};

type AuthFailure = {
  ok: false;
  response: NextResponse;
};

type AuthSuccess = {
  ok: true;
  context: AuthorizedBusinessContext;
};

type CachedAuthProfile = {
  role: Pick<RolesRow, "role" | "user_name" | "phone_number">;
  project: ProjectRow;
  expiresAt: number;
};

const AUTH_PROFILE_CACHE_TTL_MS = 30_000;
const AUTH_PROFILE_CACHE_MAX_ENTRIES = 250;

const globalForAiAuth = globalThis as typeof globalThis & {
  __buzaidAiAuthProfileCache?: Map<string, CachedAuthProfile>;
};

function getAuthProfileCache(): Map<string, CachedAuthProfile> {
  if (!globalForAiAuth.__buzaidAiAuthProfileCache) {
    globalForAiAuth.__buzaidAiAuthProfileCache = new Map();
  }
  return globalForAiAuth.__buzaidAiAuthProfileCache;
}

function readCachedAuthProfile(userId: string): CachedAuthProfile | null {
  const cache = getAuthProfileCache();
  const entry = cache.get(userId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(userId);
    return null;
  }
  return entry;
}

function writeCachedAuthProfile(
  userId: string,
  role: Pick<RolesRow, "role" | "user_name" | "phone_number">,
  project: ProjectRow,
): void {
  const cache = getAuthProfileCache();
  if (cache.size >= AUTH_PROFILE_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(userId, {
    role,
    project,
    expiresAt: Date.now() + AUTH_PROFILE_CACHE_TTL_MS,
  });
}

export function invalidateBusinessAuthCache(userId?: string): void {
  const cache = getAuthProfileCache();
  if (userId) {
    cache.delete(userId);
  } else {
    cache.clear();
  }
}

export async function requireBusinessOwner(): Promise<AuthSuccess | AuthFailure> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Your session has expired or you are not signed in. Please sign in again to use BuzAid AI.",
        },
        { status: 401 },
      ),
    };
  }

  // Always verify session above; reuse short-TTL role/project metadata to save 2 DB reads on rapid follow-ups.
  const cached = readCachedAuthProfile(user.id);
  if (cached) {
    return {
      ok: true,
      context: {
        supabase,
        user,
        role: cached.role,
        project: cached.project,
      },
    };
  }

  const [roleResult, projectResult] = await Promise.all([
    supabase
      .from("roles")
      .select("role, user_name, phone_number")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("project")
      .select(
        "id, user_id, business_name, business_logo, category, description, working_hours, country, city, town, village, suburb, latitude, longitude, created_at",
      )
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (roleResult.error) {
    console.error("[BuzaidAI] Role verification failed:", roleResult.error);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unable to verify your business account right now. Please try again." },
        { status: 500 },
      ),
    };
  }

  if (roleResult.data?.role !== "user") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "BuzAid ai is only available to registered business owner accounts." },
        { status: 403 },
      ),
    };
  }

  if (projectResult.error) {
    console.error("[BuzaidAI] Business profile lookup failed:", projectResult.error);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unable to load your business profile right now. Please try again." },
        { status: 500 },
      ),
    };
  }

  if (!projectResult.data) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "No business is linked to your account yet. Complete your business setup before using BuzAid ai.",
        },
        { status: 404 },
      ),
    };
  }

  const projectRow = projectResult.data as ProjectRow;
  writeCachedAuthProfile(user.id, roleResult.data, projectRow);

  return {
    ok: true,
    context: {
      supabase,
      user,
      role: roleResult.data,
      project: projectRow,
    },
  };
}
