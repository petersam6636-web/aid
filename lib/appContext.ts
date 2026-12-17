
import { createContext } from "react";

export type ThemePreference = "light" | "dark" | "system";

export type AppContextType = {
  userId: string;
  setUserId: (userId: string) => void;
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
};

export const AppContext = createContext<AppContextType | null>(null);

