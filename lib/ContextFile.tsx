
"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AppContext } from "@/lib/appContext";
import type { AppUserProfile, ThemePreference } from "@/lib/appContext";
import { createClient } from "@/lib/supabase/client";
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

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.trim()
  ) {
    return error.message;
  }
  return fallback;
}

export default function AppProvider({
  children,
}: {
  children: React.ReactNode;
}) {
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
        console.error("Could not load profile details:", error);
        setProfileError(
          getErrorMessage(error, "Your profile details could not be loaded."),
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

      if (loadedProfileUserIdRef.current !== nextUserId) {
        void loadUserProfileOnce(sessionUser);
      }
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      receivedAuthEvent = true;
      handleSessionUser(session?.user ?? null);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error("Unable to restore the current Supabase session:", error);
        setAuthReady(true);
        return;
      }

      if (!receivedAuthEvent) {
        handleSessionUser(data.session?.user ?? null);
      }
    });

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

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener("buzaid:profile-updated", handleProfileSync);
    };
  }, []);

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

  return (
    <AppContext.Provider
      value={{
        userId,
        setUserId,
        authReady,
        profile,
        profileLoading,
        profileError,
        setProfile,
        theme,
        setTheme: updateTheme,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}