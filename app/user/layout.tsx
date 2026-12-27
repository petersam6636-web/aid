import { Suspense } from "react";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { UserWorkspaceProvider } from "@/components/UserWorkspaceProvider";
import UserWorkspaceChrome from "@/components/UserWorkspaceChrome";
import LoadingState from "@/components/ui/LoadingState";
import { createClient } from "@/lib/supabase/server";
import { getMetadataText, getSafeProfileImageUrl } from "@/lib/profile/validation";

export default function UserLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <LoadingState
          variant="fullscreen"
          label="Loading your workspace"
          description="Setting up your business dashboard…"
          className="min-h-screen"
        />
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
    .select("role, user_name, photo")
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
    role.user_name?.trim() ||
    getMetadataText(metadata, ["full_name", "name", "display_name"]) ||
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
  const profileImage =
    getSafeProfileImageUrl(role.photo) ??
    getSafeProfileImageUrl(
      getMetadataText(metadata, [
        "avatar_url",
        "picture",
        "photo_url",
        "profile_image",
        "image_url",
      ]),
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
    </UserWorkspaceProvider>
  );
}
