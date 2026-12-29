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

  return {
    ok: true,
    context: {
      supabase,
      user,
      role: roleResult.data,
      project: projectResult.data as ProjectRow,
    },
  };
}
