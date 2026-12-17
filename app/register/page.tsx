
import { Suspense } from "react";
import { redirect } from "next/navigation";

import RegisterPage from "@/components/register/RegisterPage";

import { createClient } from "@/lib/supabase/server";

export default function Page() {
  return (
    <Suspense
      fallback={
        <main
          className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-[#0B1220] dark:text-slate-400"
          role="status"
        >
          Checking your account...
        </main>
      }
    >
      <RegisterPageContent />
    </Suspense>
  );
}

async function RegisterPageContent() {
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

  return <RegisterPage />;
}
