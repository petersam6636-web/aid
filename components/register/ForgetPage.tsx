
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { createClient } from "@/lib/supabase/client";
import { Loader2 } from "lucide-react";

export default function ForgetPage() {
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null);
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState("");
  const captchaRef = useRef<TurnstileInstance>(null);
  const [captchaWidgetKey, setCaptchaWidgetKey] = useState(0);
  const siteKey = process.env.NEXT_PUBLIC_TENSILE_SITE_KEY;

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void Promise.resolve()
      .then(() => {
      const supabase = createClient();
      if (!active) return;

      supabaseRef.current = supabase;
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (active && event === "PASSWORD_RECOVERY" && session) {
          setRecovery(true);
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();

      return supabase.auth.getSession().then(({ data: sessionData, error }) => {
        if (error) {
          setError(error.message);
        } else if (active && sessionData.session) {
          setRecovery(true);
        }
      });
      })
      .catch((clientError: unknown) => {
      if (active) {
        setError(
          clientError instanceof Error
            ? clientError.message
            : "Supabase authentication is unavailable.",
        );
      }
      });

    return () => {
      active = false;
      supabaseRef.current = null;
      unsubscribe?.();
    };
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!recovery && !siteKey) {
      setError("Account protection is not configured. Please contact support.");
      return;
    }
    if (!recovery && !captchaToken) {
      setError("Complete the security check before continuing.");
      return;
    }

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const supabase = supabaseRef.current;
      if (!supabase) {
        throw new Error(
          "Supabase authentication is unavailable. Check the project configuration and try again.",
        );
      }

      if (recovery) {
        const { error } = await supabase.auth.updateUser({
          password,
        });

        if (error) throw error;

        setMessage("Your password has been updated successfully.");

        setTimeout(() => router.replace("/register"), 1200);
      } else {
        if (!captchaToken) {
          throw new Error("Complete the security check before continuing.");
        }

        const { error } =
          await supabase.auth.resetPasswordForEmail(email.trim(), {
            redirectTo: `${window.location.origin}/forget`,
            captchaToken,
          });

        if (error) throw error;

        setMessage(
          "Password reset instructions have been sent to your email."
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
      if (!recovery) {
        setCaptchaToken(null);
        captchaRef.current?.reset();
      }
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">

        <div className="mb-10">
          <h1 className="text-3xl font-bold tracking-tight">
            {recovery ? "New password" : "Forgot password?"}
          </h1>

          <p className="text-sm text-gray-500 dark:text-gray-400 mt-3">
            {recovery
              ? "Choose a new password for your account."
              : "Enter your email and we will send you a password reset link."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">

          {!recovery ? (
            <div>
              <label className="text-sm font-medium">
                Email address
              </label>

              <input
                type="email"
                required
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100"
              />
            </div>
          ) : (
            <div>
              <label className="text-sm font-medium">
                New password
              </label>

              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100"
              />
            </div>
          )}

          {!recovery && (
            <div className="space-y-2">
              {siteKey ? (
                <Turnstile
                  key={captchaWidgetKey}
                  ref={captchaRef}
                  siteKey={siteKey}
                  options={{ action: "buzaid_auth" }}
                  onSuccess={(token) => {
                    setCaptchaToken(token);
                    setCaptchaError("");
                    setError("");
                  }}
                  onExpire={() => {
                    setCaptchaToken(null);
                    setCaptchaError("Verification expired. Please complete it again.");
                  }}
                  onError={() => {
                    setCaptchaToken(null);
                    setCaptchaError("Security verification could not load. Check your connection and try again.");
                  }}
                />
              ) : (
                <p className="text-sm text-red-600 dark:text-red-400">
                  Account protection is not configured. Please contact support.
                </p>
              )}
              {captchaError && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm text-red-600 dark:text-red-400" role="status">
                    {captchaError}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCaptchaToken(null);
                      setCaptchaError("");
                      setCaptchaWidgetKey((key) => key + 1);
                      captchaRef.current?.reset();
                    }}
                    className="text-sm font-semibold text-blue-600 underline dark:text-blue-400"
                  >
                    Retry verification
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>
          )}

          {message && (
            <p className="text-sm text-green-600 dark:text-green-400" role="status">{message}</p>
          )}

          <button
            type="submit"
            disabled={loading || (!recovery && (!siteKey || !captchaToken))}
            className="w-full rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-[#0B1220]"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Please wait...
              </>
            ) : recovery ? (
              "Update password"
            ) : (
              "Send reset link"
            )}
          </button>
        </form>

        <button
          type="button"
          onClick={() => router.replace("/register")}
          className="mt-8 text-sm text-blue-600 hover:underline"
        >
          Back to sign in
        </button>

      </div>
    </main>
  );
}
