"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";
import { usePathname, useRouter } from "next/navigation";
import { AlertCircle, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { getSafeCustomerRedirect } from "@/lib/auth/customer-redirect";
import {
  createOneTapNonce,
  isAuthRoute,
  shouldShowOneTapOnPath,
} from "@/lib/auth/session-recovery";
import { useApp } from "@/lib/useApp";

type GoogleCredentialResponse = {
  credential?: string;
};

type GoogleAccountsId = {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    nonce?: string;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    context?: "signin" | "signup" | "use";
    ux_mode?: "popup" | "redirect";
    itp_support?: boolean;
    use_fedcm_for_prompt?: boolean;
  }) => void;
  prompt: () => void;
  cancel: () => void;
};

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? "";

export default function GoogleOneTap() {
  const pathname = usePathname();
  const router = useRouter();
  const { authReady, userId, setUserId } = useApp();
  const [scriptLoaded, setScriptLoaded] = useState(
    () =>
      typeof window !== "undefined" && Boolean(window.google?.accounts?.id),
  );
  const [errorMessage, setErrorMessage] = useState("");
  const initializedRef = useRef(false);
  const signingInRef = useRef(false);

  const enabled =
    authReady &&
    !userId &&
    hasSupabaseConfig() &&
    Boolean(GOOGLE_CLIENT_ID) &&
    shouldShowOneTapOnPath(pathname);

  const handleCredential = useCallback(
    async (response: GoogleCredentialResponse, rawNonce: string) => {
      if (signingInRef.current) return;
      const credential = response.credential?.trim();
      if (!credential) {
        setErrorMessage("Google sign-in didn't return a valid account. Please try again.");
        return;
      }

      signingInRef.current = true;
      setErrorMessage("");

      try {
        const supabase = createClient();
        const { data, error } = await supabase.auth.signInWithIdToken({
          provider: "google",
          token: credential,
          nonce: rawNonce,
        });

        if (error) throw error;
        const signedInUser = data.user;
        if (!signedInUser) {
          throw new Error("We couldn't complete Google sign-in right now.");
        }

        setUserId(signedInUser.id);
        window.google?.accounts?.id?.cancel?.();

        if (isAuthRoute(window.location.pathname)) {
          const { data: roleRow } = await supabase
            .from("roles")
            .select("role")
            .eq("user_id", signedInUser.id)
            .maybeSingle();

          const nextParam = new URLSearchParams(window.location.search).get("next");
          const safeCustomerNext = getSafeCustomerRedirect(
            nextParam,
            window.location.origin,
          );

          if (roleRow?.role === "admin") {
            router.replace("/admin");
          } else if (roleRow?.role === "user") {
            router.replace(`/user?id=${encodeURIComponent(signedInUser.id)}`);
          } else {
            router.replace(safeCustomerNext ?? "/home");
          }
          return;
        }

        router.refresh();
      } catch (signInError) {
        setErrorMessage(
          getFriendlyErrorMessage(
            signInError,
            "Could not sign in with Google right now. Please try again.",
            "GoogleOneTap",
          ),
        );
      } finally {
        signingInRef.current = false;
      }
    },
    [router, setUserId],
  );

  useEffect(() => {
    if (!enabled) {
      if (initializedRef.current) {
        window.google?.accounts?.id?.cancel?.();
        initializedRef.current = false;
      }
      return;
    }

    if (!scriptLoaded || initializedRef.current) return;
    const googleId = window.google?.accounts?.id;
    if (!googleId) return;

    let cancelled = false;

    void createOneTapNonce()
      .then(({ rawNonce, hashedNonce }) => {
        if (cancelled || !window.google?.accounts?.id) return;
        initializedRef.current = true;
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            void handleCredential(response, rawNonce);
          },
          nonce: hashedNonce,
          auto_select: false,
          cancel_on_tap_outside: true,
          context: "signin",
          ux_mode: "popup",
          itp_support: true,
          use_fedcm_for_prompt: true,
        });
        window.google.accounts.id.prompt();
      })
      .catch((error: unknown) => {
        console.error("Could not initialize Google One Tap:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, handleCredential, scriptLoaded]);

  useEffect(() => {
    return () => {
      window.google?.accounts?.id?.cancel?.();
    };
  }, []);

  if (!enabled && !errorMessage) return null;

  return (
    <>
      {enabled && (
        <Script
          src="https://accounts.google.com/gsi/client"
          strategy="afterInteractive"
          onLoad={() => setScriptLoaded(true)}
          onError={() => {
            // Silently ignore if blocked by ad blockers or offline mode; manual sign-in stays available.
          }}
        />
      )}

      {errorMessage && (
        <div
          role="alert"
          className="fixed right-4 top-20 z-[120] flex max-w-sm items-start gap-2.5 rounded-xl border border-red-200 bg-white px-4 py-3 text-xs text-red-700 shadow-lg dark:border-red-500/30 dark:bg-[#111C2E] dark:text-red-200"
        >
          <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
          <p className="flex-1 leading-5">{errorMessage}</p>
          <button
            type="button"
            onClick={() => setErrorMessage("")}
            aria-label="Dismiss sign-in error"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
