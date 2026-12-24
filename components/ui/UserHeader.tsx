
"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, Bell, Search, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { INBOX_RETURN_PATH_KEY } from "@/components/NavigationHistoryTracker";

type HeaderProps = {
  profileImage?: string | null;
  userName?: string;
  userGender?: "male" | "female" | null;
  homeHref?: string;
  searchAction?: string | null;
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
  const displayUserName =
    userName ?? authenticatedProfile?.name ?? "My Profile";
  const displayProfileImage =
    profileImage ?? authenticatedProfile?.photo ?? null;
  const inboxIsActive = pathname === inboxHref;
  const profileIsActive = pathname === profileHref;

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
            profile?.photo ??
            metadataValue(["avatar_url", "picture", "photo_url", "image_url"]),
          name:
            profile?.user_name?.trim() ||
            metadataValue(["full_name", "name", "display_name"]),
        });
      }

      const conversationIds = [
        ...new Set((memberRows ?? []).map((member) => member.conversation_id)),
      ].sort();
      if (conversationIds.length === 0) {
        if (active) {
          setUnreadCount(0);
          setUnreadCountError(false);
        }
        removeChannel();
        return;
      }

      const { count, error: countError } = await supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .in("conversation_id", conversationIds)
        .neq("sender_id", authData.user.id)
        .eq("is_read", false)
        .eq(inboxHref.startsWith("/user/") ? "user_deleted" : "link_deleted", false);
      if (countError) throw countError;
      if (active) {
        setUnreadCount(count ?? 0);
        setUnreadCountError(false);
      }

      const subscriptionKey = conversationIds.join(",");
      if (channel && subscribedConversationIds !== subscriptionKey) {
        removeChannel();
      }

      if (!channel) {
        channel = supabase.channel(`unread-messages:${authData.user.id}`);
        subscribedConversationIds = subscriptionKey;
        for (const conversationId of conversationIds) {
          channel.on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "messages",
              filter: `conversation_id=eq.${conversationId}`,
            },
            () => {
              void loadUnreadCount().catch((loadError: unknown) => {
                console.error("Could not refresh the unread message count:", loadError);
                if (active) setUnreadCountError(true);
              });
            },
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
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      removeChannel();
      refreshUnreadCount();
    });

    window.addEventListener("buzaid:unread-messages-changed", onLocalUnreadChange);
    refreshUnreadCount();

    return () => {
      active = false;
      window.removeEventListener(
        "buzaid:unread-messages-changed",
        onLocalUnreadChange,
      );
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
            <form
              action={searchAction}
              method="GET"
              role="search"
              className="relative w-full"
            >
              <Search
                size={19}
                aria-hidden="true"
                className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="search"
                name="q"
                placeholder="Search anything..."
                aria-label="Search"
                className="h-12 w-full rounded-2xl border border-slate-200 bg-slate-100/80 pl-12 pr-5 text-sm font-medium text-slate-800 outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 dark:border-slate-800 dark:bg-slate-900/80 dark:text-white dark:hover:border-slate-700 dark:focus:border-blue-500 dark:focus:bg-slate-900"
              />
            </form>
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
          <form
            action={searchAction}
            method="GET"
            role="search"
            className="relative mt-3 w-full lg:hidden"
          >
            <Search
              size={18}
              aria-hidden="true"
              className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              name="q"
              placeholder="Search anything..."
              aria-label="Search"
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-100/80 pl-11 pr-4 text-sm font-medium text-slate-800 outline-none transition-all placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 dark:border-slate-800 dark:bg-slate-900/80 dark:text-white dark:focus:border-blue-500 dark:focus:bg-slate-900"
            />
          </form>
        )}
      </div>
    </header>
  );
}