import { createContext } from "react";

export type ThemePreference = "light" | "dark" | "system";

export type AppUserProfile = {
  userId: string;
  email: string;
  displayName: string;
  phoneNumber: string;
  photoUrl: string | null;
};

export type AppContextType = {
  userId: string;
  setUserId: (userId: string) => void;
  authReady: boolean;
  profile: AppUserProfile | null;
  profileLoading: boolean;
  profileError: string | null;
  setProfile: (profile: AppUserProfile | null) => void;
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
};

export const AppContext = createContext<AppContextType | null>(null);

