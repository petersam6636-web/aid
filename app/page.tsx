import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function IndexPage() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError && authError.name !== "AuthSessionMissingError") {
    throw authError;
  }

  if (user) {
    const { data: role, error: roleError } = await supabase
      .from("roles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();

    if (roleError) throw roleError;
    if (role?.role === "user") {
      redirect(`/user?id=${encodeURIComponent(user.id)}`);
    }
    if (role?.role === "admin") {
      redirect("/admin");
    }
  }

  redirect("/home");
}
