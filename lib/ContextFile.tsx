
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import { AppContext } from "@/lib/appContext";
import type { AppUserProfile, ThemePreference } from "@/lib/appContext";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage, isSessionError } from "@/lib/errors";
import {
  buildRegisterRedirectUrl,
  isAuthRoute,
  isProtectedAppRoute,
  SESSION_EXPIRED_EVENT,
} from "@/lib/auth/session-recovery";
import {
  getSafeProfileImageUrl,
  resolveProfileSnapshot,
} from "@/lib/profile/validation";

const THEME_STORAGE_KEY = "buzaid-theme";
const themeListeners = new Set<() => void>();
let currentTheme: ThemePreference | null = null;

function isThemePreference(value: string | null): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

function getServerThemeSnapshot(): ThemePreference {
  return "system";
}

function getThemeSnapshot(): ThemePreference {
  if (typeof window === "undefined") return "system";
  if (currentTheme !== null) return currentTheme;

  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    currentTheme = isThemePreference(savedTheme) ? savedTheme : "system";
  } catch (error) {
    console.error("Unable to read the saved theme preference:", error);
    currentTheme = "system";
  }

  return currentTheme;
}

function subscribeToTheme(listener: () => void) {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

function updateTheme(theme: ThemePreference) {
  currentTheme = theme;

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (error) {
    console.error("Unable to save the theme preference:", error);
  }

  themeListeners.forEach((listener) => listener());
}

export default function AppProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfileState] = useState<AppUserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const theme = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );
  const themeTimeout = useRef<number | null>(null);
  const hasAppliedTheme = useRef(false);
  const loadedProfileUserIdRef = useRef<string | null>(null);
  const inFlightProfileUserIdRef = useRef<string | null>(null);
  const hadActiveSessionRef = useRef(false);
  const redirectingToRegisterRef = useRef(false);

  const setProfile = useCallback((nextProfile: AppUserProfile | null) => {
    loadedProfileUserIdRef.current = nextProfile?.userId ?? null;
    setProfileState(nextProfile);
    if (nextProfile) {
      setProfileError(null);
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let active = true;
    let receivedAuthEvent = false;

    const redirectForExpiredSession = (reason: "session_expired" | "sign_in") => {
      if (typeof window === "undefined") return;
      const currentPath = window.location.pathname;
      if (isAuthRoute(currentPath) || redirectingToRegisterRef.current) return;

      redirectingToRegisterRef.current = true;
      hadActiveSessionRef.current = false;
      loadedProfileUserIdRef.current = null;
      inFlightProfileUserIdRef.current = null;
      setUserId("");
      setProfileState(null);
      setProfileError(null);
      setProfileLoading(false);
      setAuthReady(true);

      const destination = buildRegisterRedirectUrl({
        reason: reason === "session_expired" ? "session_expired" : undefined,
        nextPath: `${currentPath}${window.location.search}`,
      });

      void supabase.auth
        .signOut({ scope: "local" })
        .catch(() => null)
        .finally(() => {
          router.replace(destination);
          window.setTimeout(() => {
            redirectingToRegisterRef.current = false;
          }, 1_500);
        });
    };

    const loadUserProfileOnce = async (sessionUser: {
      id: string;
      email?: string | null;
      user_metadata?: Record<string, unknown> | null;
    }) => {
      const targetUserId = sessionUser.id;
      if (!targetUserId) return;
      if (
        loadedProfileUserIdRef.current === targetUserId ||
        inFlightProfileUserIdRef.current === targetUserId
      ) {
        return;
      }

      inFlightProfileUserIdRef.current = targetUserId;
      setProfileLoading(true);
      setProfileError(null);

      try {
        const { data: roleRow, error: roleError } = await supabase
          .from("roles")
          .select("id, user_name, photo, phone_number")
          .eq("user_id", targetUserId)
          .maybeSingle();

        if (roleError) throw roleError;
        if (!active || inFlightProfileUserIdRef.current !== targetUserId) return;

        const snapshot = resolveProfileSnapshot({
          roleRow,
          metadata: sessionUser.user_metadata ?? null,
        });

        loadedProfileUserIdRef.current = targetUserId;
        setProfileState({
          userId: targetUserId,
          email: sessionUser.email ?? "",
          displayName: snapshot.displayName,
          phoneNumber: snapshot.phoneNumber,
          photoUrl: snapshot.photoUrl,
        });
      } catch (error) {
        if (!active || inFlightProfileUserIdRef.current !== targetUserId) return;
        if (isSessionError(error)) {
          redirectForExpiredSession("session_expired");
          return;
        }
        setProfileError(
          getFriendlyErrorMessage(
            error,
            "Your profile details could not be loaded.",
            "AppProviderProfile",
          ),
        );
      } finally {
        if (inFlightProfileUserIdRef.current === targetUserId) {
          inFlightProfileUserIdRef.current = null;
        }
        if (active) setProfileLoading(false);
      }
    };

    const handleSessionUser = (
      sessionUser: {
        id: string;
        email?: string | null;
        user_metadata?: Record<string, unknown> | null;
      } | null,
    ) => {
      const nextUserId = sessionUser?.id ?? "";
      setUserId(nextUserId);
      setAuthReady(true);

      if (!sessionUser) {
        loadedProfileUserIdRef.current = null;
        inFlightProfileUserIdRef.current = null;
        setProfileState(null);
        setProfileError(null);
        setProfileLoading(false);
        return;
      }

      hadActiveSessionRef.current = true;
      redirectingToRegisterRef.current = false;

      if (loadedProfileUserIdRef.current !== nextUserId) {
        void loadUserProfileOnce(sessionUser);
      }
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      receivedAuthEvent = true;
      const hadSession = hadActiveSessionRef.current;
      handleSessionUser(session?.user ?? null);

      if (
        event === "SIGNED_OUT" &&
        hadSession &&
        typeof window !== "undefined" &&
        isProtectedAppRoute(window.location.pathname) &&
        !isAuthRoute(window.location.pathname)
      ) {
        redirectForExpiredSession("sign_in");
      }
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        if (isSessionError(error)) {
          const currentPath =
            typeof window !== "undefined" ? window.location.pathname : "/";
          if (isProtectedAppRoute(currentPath) || hadActiveSessionRef.current) {
            redirectForExpiredSession("session_expired");
            return;
          }
        }
        console.error("Unable to restore the current Supabase session:", error);
        setAuthReady(true);
        return;
      }

      if (!receivedAuthEvent) {
        handleSessionUser(data.session?.user ?? null);
      }
    });

    const handleSessionExpiredEvent = () => {
      redirectForExpiredSession("session_expired");
    };

    const handleProfileSync = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          userId?: string;
          name?: string;
          photo?: string | null;
          phoneNumber?: string | null;
        }>
      ).detail;
      if (!detail?.userId) return;
      const syncedUserId = detail.userId;
      loadedProfileUserIdRef.current = syncedUserId;
      setProfileState((current) => ({
        userId: syncedUserId,
        email: current?.userId === syncedUserId ? current.email : "",
        displayName:
          detail.name?.trim() ??
          (current?.userId === syncedUserId ? current.displayName : ""),
        phoneNumber:
          detail.phoneNumber?.trim() ??
          (current?.userId === syncedUserId ? current.phoneNumber : ""),
        photoUrl:
          detail.photo === undefined
            ? (current?.userId === syncedUserId ? current.photoUrl : null)
            : getSafeProfileImageUrl(detail.photo),
      }));
      setProfileError(null);
      setProfileLoading(false);
    };

    window.addEventListener("buzaid:profile-updated", handleProfileSync);
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpiredEvent);

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener("buzaid:profile-updated", handleProfileSync);
      window.removeEventListener(
        SESSION_EXPIRED_EVENT,
        handleSessionExpiredEvent,
      );
    };
  }, [router]);

  useEffect(() => {
    const applyTheme = (preference: ThemePreference, animate: boolean) => {
      const root = document.documentElement;
      const prefersDark = window.matchMedia(
        "(prefers-color-scheme: dark)"
      ).matches;
      const isDark = preference === "dark" || (preference === "system" && prefersDark);

      if (animate) {
        root.classList.add("theme-transition");
        if (themeTimeout.current !== null) {
          window.clearTimeout(themeTimeout.current);
        }
        themeTimeout.current = window.setTimeout(() => {
          root.classList.remove("theme-transition");
          themeTimeout.current = null;
        }, 280);
      }

      root.classList.toggle("dark", isDark);
      root.dataset.theme = preference;
    };

    applyTheme(theme, hasAppliedTheme.current);
    hasAppliedTheme.current = true;

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleSystemThemeChange = () => {
      if (theme === "system") applyTheme("system", true);
    };
    mediaQuery.addEventListener("change", handleSystemThemeChange);

    return () => {
      mediaQuery.removeEventListener("change", handleSystemThemeChange);
    };
  }, [theme]);

  const contextValue = useMemo(
    () => ({
      userId,
      setUserId,
      authReady,
      profile,
      profileLoading,
      profileError,
      setProfile,
      theme,
      setTheme: updateTheme,
    }),
    [userId, authReady, profile, profileLoading, profileError, setProfile, theme],
  );

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
}