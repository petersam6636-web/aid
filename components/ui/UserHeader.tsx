
"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Search,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { INBOX_RETURN_PATH_KEY } from "@/components/NavigationHistoryTracker";
import { getSafeProfileImageUrl } from "@/lib/profile/validation";

export type SearchQuickRoute = {
  label: string;
  href: string;
  description: string;
  icon: LucideIcon;
  keywords?: string[];
};

type HeaderProps = {
  profileImage?: string | null;
  userName?: string;
  userGender?: "male" | "female" | null;
  homeHref?: string;
  searchAction?: string | null;
  searchPlaceholder?: string;
  quickRoutes?: SearchQuickRoute[];
  inboxHref?: string;
  profileHref?: string;
  compact?: boolean;
  showBackButton?: boolean;
};

function ProfileAvatar({
  profileImage,
  userName,
  userGender,
  size,
}: {
  profileImage: string | null;
  userName: string;
  userGender: "male" | "female" | null;
  size: number;
}) {
  const image = profileImage ?? (userGender ? `/avatars/${userGender}.svg` : null);

  if (image) {
    return (
      <Image
        src={image}
        alt={userName}
        width={size}
        height={size}
        sizes={`${size}px`}
        loading="eager"
        unoptimized
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <UserRound
      size={size * 0.55}
      aria-hidden="true"
      className="text-slate-500 dark:text-slate-300"
    />
  );
}

export default function UserHeader({
  profileImage,
  userName,
  userGender = null,
  homeHref = "/",
  searchAction = "/search",
  searchPlaceholder = "Search anything...",
  quickRoutes,
  inboxHref = "/inbox",
  profileHref = "/profile",
  compact = false,
  showBackButton = false,
}: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const supabase = useMemo(() => createClient(), []);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadCountError, setUnreadCountError] = useState(false);
  const [authenticatedProfile, setAuthenticatedProfile] = useState<{
    photo: string | null;
    name: string | null;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const desktopSearchRef = useRef<HTMLDivElement>(null);
  const mobileSearchRef = useRef<HTMLDivElement>(null);
  const displayUserName =
    authenticatedProfile?.name?.trim() || userName || "My Profile";
  const displayProfileImage = authenticatedProfile
    ? authenticatedProfile.photo
    : getSafeProfileImageUrl(profileImage);
  const inboxIsActive = pathname === inboxHref;
  const profileIsActive = pathname === profileHref;

  const hasQuickRoutes = Boolean(quickRoutes && quickRoutes.length > 0);
  const filteredQuickRoutes = useMemo(() => {
    if (!quickRoutes || quickRoutes.length === 0) return [];
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) return quickRoutes;
    return quickRoutes.filter((route) => {
      const haystack = [
        route.label,
        route.description,
        route.href,
        ...(route.keywords ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [quickRoutes, searchQuery]);

  useEffect(() => {
    if (!searchOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        desktopSearchRef.current?.contains(target) ||
        mobileSearchRef.current?.contains(target)
      ) {
        return;
      }
      setSearchOpen(false);
      setHighlightedIndex(-1);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [searchOpen]);

  const navigateToQuickRoute = (href: string) => {
    setSearchOpen(false);
    setHighlightedIndex(-1);
    setSearchQuery("");
    router.push(href);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!hasQuickRoutes) return;
    if (event.key === "Escape") {
      setSearchOpen(false);
      setHighlightedIndex(-1);
      event.currentTarget.blur();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!searchOpen) {
        setSearchOpen(true);
        setHighlightedIndex(0);
        return;
      }
      setHighlightedIndex((prev) =>
        filteredQuickRoutes.length === 0
          ? -1
          : (prev + 1) % filteredQuickRoutes.length,
      );
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!searchOpen || filteredQuickRoutes.length === 0) return;
      setHighlightedIndex((prev) =>
        prev <= 0 ? filteredQuickRoutes.length - 1 : prev - 1,
      );
      return;
    }
    if (event.key === "Enter" && searchOpen && highlightedIndex >= 0) {
      const targetRoute = filteredQuickRoutes[highlightedIndex];
      if (targetRoute) {
        event.preventDefault();
        navigateToQuickRoute(targetRoute.href);
      }
    }
  };

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    if (hasQuickRoutes && searchQuery.trim() && filteredQuickRoutes.length === 1) {
      event.preventDefault();
      navigateToQuickRoute(filteredQuickRoutes[0].href);
      return;
    }
    setSearchOpen(false);
    setHighlightedIndex(-1);
  };

  const renderQuickRoutesPopup = (listboxId: string) => {
    if (!hasQuickRoutes || !searchOpen) return null;

    return (
      <div
        id={listboxId}
        role="listbox"
        aria-label="Quick navigation"
        className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xl shadow-slate-900/10 dark:border-[#253247] dark:bg-[#111C2E] dark:shadow-2xl dark:shadow-black/50"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-[#253247]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {searchQuery.trim() ? "Matching pages" : "Quick navigation"}
          </span>
          <span className="hidden text-[11px] text-slate-400 dark:text-slate-500 sm:inline">
            Click to open
          </span>
        </div>

        {filteredQuickRoutes.length > 0 ? (
          <ul className="max-h-80 divide-y divide-slate-100/80 overflow-y-auto p-1.5 dark:divide-[#253247]/60">
            {filteredQuickRoutes.map((route, index) => {
              const Icon = route.icon;
              const isCurrent =
                pathname === route.href ||
                pathname.startsWith(`${route.href}/`);
              const isHighlighted = index === highlightedIndex;

              return (
                <li key={route.href} role="option" aria-selected={isHighlighted || isCurrent}>
                  <button
                    type="button"
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => navigateToQuickRoute(route.href)}
                    className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      isHighlighted || isCurrent
                        ? "bg-blue-50 text-blue-700 dark:bg-[#172A46] dark:text-blue-200"
                        : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#172A46]/70"
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                        isHighlighted || isCurrent
                          ? "bg-blue-600 text-white"
                          : "bg-slate-100 text-slate-600 group-hover:bg-blue-100 group-hover:text-blue-600 dark:bg-[#0B1220] dark:text-slate-300 dark:group-hover:bg-blue-500/20 dark:group-hover:text-blue-300"
                      }`}
                    >
                      <Icon size={17} aria-hidden="true" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {route.label}
                        </span>
                        {isCurrent && (
                          <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                            Current
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {route.description}
                      </p>
                    </div>

                    <ArrowUpRight
                      size={16}
                      aria-hidden="true"
                      className={`shrink-0 transition-transform ${
                        isHighlighted
                          ? "translate-x-0.5 -translate-y-0.5 text-blue-600 dark:text-blue-400"
                          : "text-slate-400 group-hover:text-blue-600 dark:text-slate-500 dark:group-hover:text-blue-400"
                      }`}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="px-4 py-5 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              No matching pages
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Press Enter to search for &ldquo;{searchQuery.trim()}&rdquo;
            </p>
          </div>
        )}
      </div>
    );
  };

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("buzaid:unread-count", {
        detail: { count: unreadCount, unavailable: unreadCountError },
      }),
    );
  }, [unreadCount, unreadCountError]);

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let subscribedConversationIds = "";

    const removeChannel = () => {
      if (!channel) return;
      const currentChannel = channel;
      channel = null;
      subscribedConversationIds = "";
      void supabase.removeChannel(currentChannel);
    };

    const loadUnreadCount = async () => {
      const {
        data: sessionData,
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        if (active) {
          setUnreadCount(0);
          setUnreadCountError(false);
          setAuthenticatedProfile(null);
        }
        removeChannel();
        return;
      }

      const {
        data: authData,
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) {
        if (active) {
          setUnreadCount(0);
          setUnreadCountError(false);
          setAuthenticatedProfile(null);
        }
        removeChannel();
        return;
      }

      const [membersResult, profileResult] = await Promise.all([
        supabase
          .from("conversation_members")
          .select("conversation_id")
          .eq("user_id", authData.user.id),
        supabase
          .from("roles")
          .select("user_name,photo")
          .eq("user_id", authData.user.id)
          .maybeSingle(),
      ]);
      const { data: memberRows, error: membersError } = membersResult;
      const { data: profile, error: profileError } = profileResult;
      if (membersError) throw membersError;
      if (profileError) {
        console.error("Could not load the signed-in profile photo:", profileError);
      }

      const metadata = authData.user.user_metadata;
      const metadataValue = (keys: string[]) =>
        keys
          .map((key) => metadata[key])
          .find(
            (value): value is string =>
              typeof value === "string" && value.trim().length > 0,
          ) ?? null;
      if (active) {
        setAuthenticatedProfile({
          photo:
            getSafeProfileImageUrl(profile?.photo) ??
            getSafeProfileImageUrl(
              metadataValue(["avatar_url", "picture", "photo_url", "image_url"]),
            ),
          name:
            profile?.user_name?.trim() ||
            metadataValue(["full_name", "name", "display_name"]),
        });
      }

      const isBusinessHeader = inboxHref.startsWith("/user/");
      const conversationIds = [
        ...new Set((memberRows ?? []).map((member) => member.conversation_id)),
      ].sort();
      if (conversationIds.length === 0 && !isBusinessHeader) {
        if (active) {
          setUnreadCount(0);
          setUnreadCountError(false);
        }
        removeChannel();
        return;
      }

      const [messagesCountResult, announcementsCountResult] = await Promise.all([
        conversationIds.length > 0
          ? supabase
              .from("messages")
              .select("id", { count: "exact", head: true })
              .in("conversation_id", conversationIds)
              .neq("sender_id", authData.user.id)
              .or("is_read.eq.false,is_read.is.null")
              .eq(isBusinessHeader ? "user_deleted" : "link_deleted", false)
          : Promise.resolve({ count: 0, error: null }),
        isBusinessHeader
          ? supabase
              .from("user_messages")
              .select("id", { count: "exact", head: true })
              .eq("user_id", authData.user.id)
              .or("is_read.eq.false,is_read.is.null")
          : Promise.resolve({ count: 0, error: null }),
      ]);
      if (messagesCountResult.error) throw messagesCountResult.error;
      if (announcementsCountResult.error) {
        console.error(
          "Could not load unread announcement count:",
          announcementsCountResult.error,
        );
      }
      if (active) {
        setUnreadCount(
          (messagesCountResult.count ?? 0) +
            (announcementsCountResult.count ?? 0),
        );
        setUnreadCountError(false);
      }

      const subscriptionKey = `${conversationIds.join(",")}|ann:${isBusinessHeader ? "1" : "0"}`;
      if (channel && subscribedConversationIds !== subscriptionKey) {
        removeChannel();
      }

      if (!channel) {
        channel = supabase.channel(`unread-messages:${authData.user.id}`);
        subscribedConversationIds = subscriptionKey;
        const onRealtimeChange = () => {
          void loadUnreadCount().catch((loadError: unknown) => {
            console.error("Could not refresh the unread message count:", loadError);
            if (active) setUnreadCountError(true);
          });
        };
        for (const conversationId of conversationIds) {
          channel.on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "messages",
              filter: `conversation_id=eq.${conversationId}`,
            },
            onRealtimeChange,
          );
        }
        if (isBusinessHeader) {
          channel.on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "user_messages",
              filter: `user_id=eq.${authData.user.id}`,
            },
            onRealtimeChange,
          );
        }
        channel.subscribe((status) => {
          if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT"
          ) {
            console.error("Unread message updates are unavailable:", status);
            if (active) setUnreadCountError(true);
          }
        });
      }
    };

    const refreshUnreadCount = () => {
      void loadUnreadCount().catch((loadError: unknown) => {
        console.error("Could not load the unread message count:", loadError);
        if (active) setUnreadCountError(true);
      });
    };
    const onLocalUnreadChange = () => refreshUnreadCount();
    const onProfileUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{ name?: string; photo?: string | null }>
      ).detail;
      if (!active || !detail) return;
      setAuthenticatedProfile({
        name: detail.name?.trim() || null,
        photo: getSafeProfileImageUrl(detail.photo),
      });
    };
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      removeChannel();
      refreshUnreadCount();
    });

    window.addEventListener("buzaid:unread-messages-changed", onLocalUnreadChange);
    window.addEventListener("buzaid:profile-updated", onProfileUpdated);
    refreshUnreadCount();

    return () => {
      active = false;
      window.removeEventListener(
        "buzaid:unread-messages-changed",
        onLocalUnreadChange,
      );
      window.removeEventListener("buzaid:profile-updated", onProfileUpdated);
      subscription.unsubscribe();
      removeChannel();
    };
  }, [inboxHref, supabase]);

  const handleBack = () => {
    const savedRoute = window.sessionStorage.getItem(INBOX_RETURN_PATH_KEY);
    if (savedRoute?.startsWith("/") && !savedRoute.startsWith("//")) {
      const returnUrl = new URL(savedRoute, window.location.origin);
      if (
        returnUrl.origin === window.location.origin &&
        returnUrl.pathname !== "/indox" &&
        returnUrl.pathname !== "/inbox" &&
        returnUrl.pathname !== "/user/inbox"
      ) {
        window.sessionStorage.removeItem(INBOX_RETURN_PATH_KEY);
        window.dispatchEvent(new Event("buzaid:return-navigation"));
        router.push(`${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}`);
        return;
      }
    }

    router.push(homeHref);
  };

  const inboxLabel = unreadCountError
    ? "Open inbox; unread message count is unavailable"
    : unreadCount > 0
      ? `Open notifications and inbox, ${unreadCount} unread messages`
      : "Open notifications and inbox";
  const unreadBadge = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <header className={`${compact ? "relative" : "sticky top-0"} z-50 w-full border-b border-slate-200/80 bg-white/95 backdrop-blur-xl dark:border-slate-800/80 dark:bg-[#0B1220]/95`}>
      <div className={compact ? "w-full px-3 py-2" : "mx-auto w-full max-w-7xl px-4 py-3 sm:px-6 lg:px-8"}>
        <div
          className={`hidden items-center lg:grid ${
            searchAction
              ? "lg:grid-cols-[1fr_minmax(280px,520px)_1fr] lg:gap-8"
              : "lg:grid-cols-[1fr_auto]"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {showBackButton && (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Go back"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ArrowLeft size={19} />
              </button>
            )}
            <Link
              href={homeHref}
              className="group flex min-w-0 w-fit items-center gap-3"
              aria-label="Buzaid dashboard"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-0.5 shadow-sm transition-transform duration-200 group-hover:scale-105 dark:border-slate-700">
                <Image
                  src="/logo.png"
                  alt=""
                  width={40}
                  height={40}
                  priority
                  className="h-full w-full object-contain"
                />
              </span>

              <span className="truncate text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                Buzaid
              </span>
            </Link>
          </div>

          {searchAction && (
            <div ref={desktopSearchRef} className="relative w-full">
              <form
                action={searchAction}
                method="GET"
                role="search"
                onSubmit={handleSearchSubmit}
                className="relative w-full"
              >
                <Search
                  size={19}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="search"
                  name="q"
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
                    if (hasQuickRoutes) {
                      setSearchOpen(true);
                      setHighlightedIndex(-1);
                    }
                  }}
                  onFocus={() => {
                    if (hasQuickRoutes) setSearchOpen(true);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  autoComplete="off"
                  role={hasQuickRoutes ? "combobox" : undefined}
                  aria-autocomplete={hasQuickRoutes ? "list" : undefined}
                  aria-controls={
                    hasQuickRoutes && searchOpen
                      ? "header-quick-routes-desktop"
                      : undefined
                  }
                  aria-expanded={hasQuickRoutes ? searchOpen : undefined}
                  aria-haspopup={hasQuickRoutes ? "listbox" : undefined}
                  placeholder={searchPlaceholder}
                  aria-label="Search"
                  className={`h-12 w-full rounded-2xl border pl-12 pr-5 text-sm font-medium text-slate-800 outline-none transition-all placeholder:text-slate-400 dark:text-white ${
                    searchOpen && hasQuickRoutes
                      ? "border-blue-500 bg-white ring-4 ring-blue-500/10 dark:border-blue-500 dark:bg-[#111C2E]"
                      : "border-slate-200 bg-slate-100/80 hover:border-slate-300 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-slate-700 dark:focus:border-blue-500 dark:focus:bg-slate-900"
                  }`}
                />
              </form>
              {renderQuickRoutesPopup("header-quick-routes-desktop")}
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
            <Link
              href={inboxHref}
              aria-current={inboxIsActive ? "page" : undefined}
              aria-label={inboxLabel}
              title={
                unreadCountError
                  ? "Unread message count unavailable"
                  : unreadCount > 0
                    ? `${unreadCount} unread messages`
                    : "Notifications"
              }
              className={`relative flex h-11 w-11 items-center justify-center rounded-xl border transition-all ${
                inboxIsActive
                  ? "border-blue-200 bg-blue-50 text-blue-600 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
                  : "border-slate-200 text-slate-600 hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600 dark:border-slate-800 dark:text-slate-300 dark:hover:border-blue-500/30 dark:hover:bg-blue-500/10 dark:hover:text-blue-400"
              }`}
            >
              <Bell size={21} strokeWidth={1.9} />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-blue-600 px-1 text-[10px] font-bold leading-none text-white dark:border-[#0B1220]">
                  {unreadBadge}
                </span>
              )}
              {unreadCountError && unreadCount === 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-amber-500 text-white dark:border-[#0B1220]">
                  <AlertCircle size={12} aria-hidden="true" />
                </span>
              )}
            </Link>
            <Link
              href={profileHref}
              aria-current={profileIsActive ? "page" : undefined}
              aria-label={`Open profile for ${displayUserName}`}
              title={displayUserName}
              className={`flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border-2 bg-slate-100 transition-all hover:border-blue-500 dark:bg-slate-800 ${
                profileIsActive
                  ? "border-blue-500 dark:border-blue-400"
                  : "border-slate-200 dark:border-slate-700"
              }`}
            >
              <ProfileAvatar
                profileImage={displayProfileImage}
                userName={displayUserName}
                userGender={userGender}
                size={40}
              />
            </Link>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            {showBackButton && (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Go back"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ArrowLeft size={19} />
              </button>
            )}
            <Link
              href={homeHref}
              className="flex min-w-0 items-center gap-2.5"
              aria-label="Buzaid dashboard"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-0.5 shadow-sm dark:border-slate-700">
                <Image
                  src="/logo.png"
                  alt=""
                  width={36}
                  height={36}
                  priority
                  className="h-full w-full object-contain"
                />
              </span>

              <span className="truncate text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                Buzaid
              </span>
            </Link>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href={inboxHref}
              aria-current={inboxIsActive ? "page" : undefined}
              aria-label={inboxLabel}
              title={
                unreadCountError
                  ? "Unread message count unavailable"
                  : unreadCount > 0
                    ? `${unreadCount} unread messages`
                    : "Notifications"
              }
              className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                inboxIsActive
                  ? "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300"
                  : "text-slate-600 hover:bg-blue-50 hover:text-blue-600 dark:text-slate-300 dark:hover:bg-blue-500/10 dark:hover:text-blue-400"
              }`}
            >
              <Bell size={21} strokeWidth={1.9} />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-blue-600 px-1 text-[10px] font-bold leading-none text-white dark:border-[#0B1220]">
                  {unreadBadge}
                </span>
              )}
              {unreadCountError && unreadCount === 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-amber-500 text-white dark:border-[#0B1220]">
                  <AlertCircle size={12} aria-hidden="true" />
                </span>
              )}
            </Link>
            <Link
              href={profileHref}
              aria-current={profileIsActive ? "page" : undefined}
              aria-label={`Open profile for ${displayUserName}`}
              title={displayUserName}
              className={`flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border-2 bg-slate-100 dark:bg-slate-800 ${
                profileIsActive
                  ? "border-blue-500 dark:border-blue-400"
                  : "border-slate-200 dark:border-slate-700"
              }`}
            >
              <ProfileAvatar
                profileImage={displayProfileImage}
                userName={displayUserName}
                userGender={userGender}
                size={36}
              />
            </Link>
          </div>
        </div>

        {searchAction && (
          <div ref={mobileSearchRef} className="relative mt-3 w-full lg:hidden">
            <form
              action={searchAction}
              method="GET"
              role="search"
              onSubmit={handleSearchSubmit}
              className="relative w-full"
            >
              <Search
                size={18}
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="search"
                name="q"
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  if (hasQuickRoutes) {
                    setSearchOpen(true);
                    setHighlightedIndex(-1);
                  }
                }}
                onFocus={() => {
                  if (hasQuickRoutes) setSearchOpen(true);
                }}
                onKeyDown={handleSearchKeyDown}
                autoComplete="off"
                role={hasQuickRoutes ? "combobox" : undefined}
                aria-autocomplete={hasQuickRoutes ? "list" : undefined}
                aria-controls={
                  hasQuickRoutes && searchOpen
                    ? "header-quick-routes-mobile"
                    : undefined
                }
                aria-expanded={hasQuickRoutes ? searchOpen : undefined}
                aria-haspopup={hasQuickRoutes ? "listbox" : undefined}
                placeholder={searchPlaceholder}
                aria-label="Search"
                className={`h-11 w-full rounded-xl border pl-11 pr-4 text-sm font-medium text-slate-800 outline-none transition-all placeholder:text-slate-400 dark:text-white ${
                  searchOpen && hasQuickRoutes
                    ? "border-blue-500 bg-white ring-4 ring-blue-500/10 dark:border-blue-500 dark:bg-[#111C2E]"
                    : "border-slate-200 bg-slate-100/80 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 dark:border-slate-800 dark:bg-slate-900/80 dark:focus:border-blue-500 dark:focus:bg-slate-900"
                }`}
              />
            </form>
            {renderQuickRoutesPopup("header-quick-routes-mobile")}
          </div>
        )}
      </div>
    </header>
  );
}