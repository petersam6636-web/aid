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

  const { data: roleRow, error: roleError } = await supabase
    .from("roles")
    .select("role, user_name, phone_number")
    .eq("user_id", user.id)
    .maybeSingle();

  if (roleError) {
    console.error("[BuzaidAI] Role verification failed:", roleError);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unable to verify your business account right now. Please try again." },
        { status: 500 },
      ),
    };
  }

  if (roleRow?.role !== "user") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "BuzAid AI is only available to registered business owner accounts." },
        { status: 403 },
      ),
    };
  }

  const { data: project, error: projectError } = await supabase
    .from("project")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (projectError) {
    console.error("[BuzaidAI] Business profile lookup failed:", projectError);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unable to load your business profile right now. Please try again." },
        { status: 500 },
      ),
    };
  }

  if (!project) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "No business is linked to your account yet. Complete your business setup before using BuzAid AI.",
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
      role: roleRow,
      project: project as ProjectRow,
    },
  };
}
