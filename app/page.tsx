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
    console.error("Could not verify the session on the app entry page:", authError);
    redirect("/home");
  }

  if (user) {
    const { data: role, error: roleError } = await supabase
      .from("roles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();

    if (roleError) {
      console.error("Could not load the account role on the app entry page:", roleError);
      redirect("/home");
    }
    if (role?.role === "user") {
      redirect(`/user?id=${encodeURIComponent(user.id)}`);
    }
    if (role?.role === "admin") {
      redirect("/admin");
    }
  }

  redirect("/home");
}
