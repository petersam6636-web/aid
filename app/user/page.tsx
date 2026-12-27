import { Suspense } from "react";
import { redirect } from "next/navigation";
import LoadingState from "@/components/ui/LoadingState";
import { createClient } from "@/lib/supabase/server";

export default function UserPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  return (
    <Suspense
      fallback={
        <LoadingState
          variant="section"
          label="Verifying your account"
          description="Taking you to your dashboard…"
          className="min-h-[70vh]"
        />
      }
    >
      <UserRedirect searchParams={searchParams} />
    </Suspense>
  );
}

async function UserRedirect({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}): Promise<never> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error && error.name !== "AuthSessionMissingError") throw error;
  if (!user) redirect("/register");

  const { id } = await searchParams;
  if (id === undefined) {
    redirect(`/user?id=${encodeURIComponent(user.id)}`);
  }
  if (typeof id !== "string" || id !== user.id) {
    redirect("/register");
  }

  const { data: role, error: roleError } = await supabase
    .from("roles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (roleError) throw roleError;
  if (role?.role !== "user") redirect("/register");

  redirect(`/user/queue?id=${encodeURIComponent(user.id)}`);
}