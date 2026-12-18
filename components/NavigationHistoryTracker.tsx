"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

export const INBOX_RETURN_PATH_KEY = "buzaid:inbox-return-path";

function isInboxPath(pathname: string) {
  return (
    pathname === "/indox" ||
    pathname === "/inbox" ||
    pathname === "/user/inbox"
  );
}

export default function NavigationHistoryTracker() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    if (isInboxPath(pathname)) return;

    const route = search ? `${pathname}?${search}` : pathname;
    window.sessionStorage.setItem(INBOX_RETURN_PATH_KEY, route);
  }, [pathname, search]);

  return null;
}
