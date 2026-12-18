"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import UserNavigation from "@/components/UserNavigation";
import UserHeader from "@/components/ui/UserHeader";

export default function UserWorkspaceChrome({
  children,
  profileImage,
  userName,
  userGender,
}: {
  children: ReactNode;
  profileImage: string | null;
  userName: string;
  userGender: "male" | "female" | null;
}) {
  const pathname = usePathname();

  if (pathname === "/user/inbox") {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-screen">
      <UserNavigation />
      <div className="min-w-0 flex-1 lg:pl-64">
        <UserHeader
          profileImage={profileImage}
          userName={userName}
          userGender={userGender}
          homeHref="/user/queue"
          searchAction="/explore"
          inboxHref="/user/inbox"
          profileHref="/user/settings"
        />
        <div className="mx-auto w-full max-w-[1600px] px-2.5 pb-28 sm:px-4 lg:px-6 lg:pb-10">
          {children}
        </div>
      </div>
    </div>
  );
}
