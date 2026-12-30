import { Suspense } from "react";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { UserWorkspaceProvider } from "@/components/UserWorkspaceProvider";
import UserWorkspaceChrome from "@/components/UserWorkspaceChrome";
import CustomerMessageAlertBridge from "@/components/ai/CustomerMessageAlertBridge";
import { createClient } from "@/lib/supabase/server";

function getMetadataText(
  metadata: Record<string, unknown>,
  keys: string[]
): string | null {
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return null;
}

function getSafeImageUrl(value: string | null): string | null {
  if (!value) return null;

  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

export default function UserLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div
          className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-[#0B1220] dark:text-slate-400"
          role="status"
        >
          Loading your workspace…
        </div>
      }
    >
      <UserWorkspaceLayout>{children}</UserWorkspaceLayout>
    </Suspense>
  );
}

async function UserWorkspaceLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError && authError.name !== "AuthSessionMissingError") {
    throw authError;
  }

  if (!user) {
    redirect("/register");
  }

  const { data: role, error: roleError } = await supabase
    .from("roles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (roleError) {
    throw roleError;
  }

  if (role?.role !== "user") {
    redirect("/register");
  }

  const metadata = user.user_metadata;
  const emailName = user.email
    ?.split("@", 1)[0]
    ?.replace(/[._-]+/g, " ")
    .trim();
  const userName =
    getMetadataText(metadata, ["full_name", "name", "display_name"]) ??
    (emailName
      ? `${emailName.charAt(0).toUpperCase()}${emailName.slice(1)}`
      : "User");
  const genderValue = getMetadataText(metadata, ["gender", "sex"])?.toLowerCase();
  const userGender =
    genderValue === "male" || genderValue === "man"
      ? "male"
      : genderValue === "female" || genderValue === "woman"
        ? "female"
        : null;
  const profileImage = getSafeImageUrl(
    getMetadataText(metadata, [
      "avatar_url",
      "picture",
      "photo_url",
      "profile_image",
      "image_url",
    ])
  );

  return (
    <UserWorkspaceProvider key={user.id} userId={user.id}>
      <UserWorkspaceChrome
        profileImage={profileImage}
        userName={userName}
        userGender={userGender}
      >
        {children}
      </UserWorkspaceChrome>
      <CustomerMessageAlertBridge userId={user.id} />
    </UserWorkspaceProvider>
  );
}
