import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getGerminiManager } from "@/lib/ai/germini-manager";

/**
 * Strictly admin-only endpoint returning safe GERMINI pool health metrics.
 * Only exposes identifiers ("KEY 1".."KEY 7"), counts, statuses, and latency.
 * Never returns API key values or key prefixes.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  const { data: roleRow, error: roleError } = await supabase
    .from("roles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (roleError) {
    return NextResponse.json(
      { error: "Could not verify account permissions." },
      { status: 500 },
    );
  }

  if (roleRow?.role !== "admin") {
    return NextResponse.json(
      { error: "Administrator access required." },
      { status: 403 },
    );
  }

  return NextResponse.json(getGerminiManager().getHealthSnapshot(), {
    headers: { "Cache-Control": "no-store" },
  });
}
