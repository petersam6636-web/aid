
"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppContext } from "@/lib/appContext";
import type { ThemePreference } from "@/lib/appContext";
import { createClient } from "@/lib/supabase/client";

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
  const [userId, setUserId] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const theme = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );
  const themeTimeout = useRef<number | null>(null);
  const hasAppliedTheme = useRef(false);

  useEffect(() => {
    const supabase = createClient();
    let receivedAuthEvent = false;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      receivedAuthEvent = true;
      setUserId(session?.user.id ?? "");
      setAuthReady(true);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error("Unable to restore the current Supabase session:", error);
        setAuthReady(true);
        return;
      }

      if (!receivedAuthEvent) {
        setUserId(data.session?.user.id ?? "");
        setAuthReady(true);
      }
    });

    return () => subscription.unsubscribe();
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
      value={{ userId, setUserId, authReady, theme, setTheme: updateTheme }}
    >
      {children}
    </AppContext.Provider>
  );
}