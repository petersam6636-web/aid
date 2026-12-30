"use client";

import { usePathname } from "next/navigation";
import UserHeader from "@/components/ui/UserHeader";

const customerRouteRoots = [
  "/home",
  "/explore",
  "/queue",
  "/history",
  "/profile",
  "/indox",
  "/inbox",
  "/settings",
];

export default function CustomerHeader() {
  const pathname = usePathname();

  if (
    pathname === "/indox" ||
    pathname === "/inbox" ||
    pathname.startsWith("/search")
  ) {
    return null;
  }

  if (!customerRouteRoots.some((route) => pathname.startsWith(route))) {
    return null;
  }

  return (
    <UserHeader
      homeHref="/home"
      searchAction={null}
      inboxHref="/indox"
      profileHref="/settings"
    />
  );
}
