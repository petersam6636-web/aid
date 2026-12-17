import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import ProjectRegistrationForm from "@/components/projectDetails/ProjectRegistrationForm";
import { createClient } from "@/lib/supabase/server";

export default function BusinessRegistrationPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-slate-50 px-3 py-8 dark:bg-[#0B1220] sm:px-6 sm:py-12">
          <p
            role="status"
            className="text-sm text-slate-600 dark:text-slate-300"
          >
            Loading your account...
          </p>
        </main>
      }
    >
      <BusinessRegistrationContent />
    </Suspense>
  );
}

async function BusinessRegistrationContent() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError && authError.name !== "AuthSessionMissingError") {
    throw authError;
  }

  if (!user) {
    redirect("/register?next=%2Fsettings%2Fregister");
  }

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
  if (role?.role !== "customer") {
    throw new Error("Your account role could not be verified.");
  }

  const { data: project, error: projectError } = await supabase
    .from("project")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (projectError) throw projectError;

  return (
    <main className="relative min-h-[100svh] bg-slate-50 px-2 md:px-6 dark:bg-[#0B1220]">
      {project ? (
        <section className="mx-auto mt-12 max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-700 dark:bg-[#111C2E]">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Business details already saved
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
            Your project is saved. This form does not change your account role, so business dashboard access is not active yet.
          </p>
          <Link
            href="/profile"
            className="mt-5 inline-flex min-h-10 items-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
          >
            Return to settings
          </Link>
        </section>
      ) : (
        <ProjectRegistrationForm userId={user.id} />
      )}
    </main>
  );
}
