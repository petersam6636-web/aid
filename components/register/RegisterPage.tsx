
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getSafeCustomerRedirect } from "@/lib/auth/customer-redirect";
import { Loader2 } from "lucide-react";
import { useApp } from "@/lib/useApp";
import AuthCaptcha from "./AuthCaptcha";

type Role = "customer" | "user" | "admin";

function getAuthErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  if (typeof error === "string" && error) return error;
  return "Authentication failed. Please try again.";
}

function getAuthErrorHint(message: string) {
  if (/confirmation email|sending email|smtp/i.test(message)) {
    return "Check Supabase Dashboard > Authentication > SMTP Settings. Verify your SMTP credentials, sender address/domain, and provider delivery logs or rate limits.";
  }
  if (/captcha/i.test(message)) {
    return "Check that CAPTCHA protection is enabled in Supabase Auth and configured with the matching Turnstile secret.";
  }
  return "";
}

export default function RegisterPage() {
  const router = useRouter();
  const { setUserId } = useApp();

  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaError, setCaptchaError] = useState("");
  const [useEmailCaptcha, setUseEmailCaptcha] = useState(false);
  const authPanelRef = useRef<HTMLElement>(null);
  const [captchaWidgetKey, setCaptchaWidgetKey] = useState(0);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const siteKey = process.env.NEXT_PUBLIC_TENSILE_SITE_KEY;

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const animation = authPanelRef.current?.animate(
      [
        { opacity: 0, transform: "scale(0.97)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: 150, easing: "ease-out" },
    );

    return () => animation?.cancel();
  }, [isLogin]);

  useEffect(() => {
    let active = true;

    const checkCurrentUserRole = async () => {
      const supabase = createClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError && authError.name !== "AuthSessionMissingError") {
        throw authError;
      }

      if (!user) return;

      const { data: roleData, error: roleError } = await supabase
        .from("roles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle();

      if (roleError) throw roleError;

      if (roleData?.role === "customer") {
        const destination = getRegistrationDestination();
        if (destination) {
          setUserId(user.id);
          router.replace(destination);
          return;
        }
      }

      if (roleData?.role === "user") {
        setUserId(user.id);
        router.replace(`/user?id=${encodeURIComponent(user.id)}`);
        return;
      }

      if (roleData?.role === "admin") {
        setUserId(user.id);
        router.replace("/admin");
        return;
      }

    };

    void checkCurrentUserRole().catch((checkError: unknown) => {
      if (!active) return;
      setError(getAuthErrorMessage(checkError));
    });

    return () => {
      active = false;
    };
  }, [router, setUserId]);

  function getRegistrationDestination() {
    if (typeof window === "undefined") return null;
    return getSafeCustomerRedirect(
      new URLSearchParams(window.location.search).get("next"),
      window.location.origin,
    );
  }

  function getAuthCallbackUrl() {
    const callbackUrl = new URL("/auth/callback", window.location.origin);
    const destination = getRegistrationDestination();
    if (destination) {
      callbackUrl.searchParams.set("next", destination);
    }
    return callbackUrl.toString();
  }

  function redirectUser(role: Role, userId?: string) {
    const registrationDestination = getRegistrationDestination();
    if (role === "customer" && registrationDestination) {
      router.replace(registrationDestination);
      return;
    }

    const routes: Record<Role, string> = {
      customer: "/",
      user: userId ? `/user?id=${encodeURIComponent(userId)}` : "/user",
      admin: "/admin",
    };

    router.replace(routes[role]);
  }

  async function handleGoogle() {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: getAuthCallbackUrl(),
        },
      });

      if (error) throw error;
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Something went wrong.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!siteKey) {
      setError("Account protection is not configured. Please contact support.");
      return;
    }
    if (!useEmailCaptcha || !captchaToken) {
      setError("Complete the security check before continuing.");
      return;
    }

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const supabase = createClient();

      if (isLogin) {
        const { data, error } =
          await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
            options: { captchaToken },
          });

        if (error) throw error;

        setUserId(data.user.id);

        const { data: roleData, error: roleError } =
          await supabase
            .from("roles")
            .select("role")
            .eq("user_id", data.user.id)
            .single();

        if (roleError) throw roleError;

        redirectUser(roleData.role as Role, data.user.id);
      } else {
        const { data, error } =
          await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              captchaToken,
              emailRedirectTo: getAuthCallbackUrl(),
            },
          });

        if (error) throw error;

        if (data.user) setUserId(data.user.id);

        if (!data.session) {
          setMessage(
            "Account created! Please check your email to confirm your account."
          );
        } else if (data.user) {
          redirectUser("customer", data.user.id);
        } else {
          throw new Error("The new account could not be identified.");
        }
      }
    } catch (err) {
      setError(getAuthErrorMessage(err));
    } finally {
      setLoading(false);
      setCaptchaToken(null);
      setCaptchaWidgetKey((key) => key + 1);
    }
  }

  const errorHint = getAuthErrorHint(error);

  return (
    <main className="min-h-screen flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">

        <div className="mb-10 text-center">
          <h1 className="text-3xl font-bold tracking-tight">
            Buzaid
          </h1>

          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            {isLogin
              ? "Welcome back. Sign in to continue."
              : "Create your account and get started."}
          </p>
        </div>

        <section
          ref={authPanelRef}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#101827]"
        >
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="register-email" className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Email address
              </label>
              <input
                id="register-email"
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

            <div>
              <label htmlFor="register-password" className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Password
              </label>
              <input
                id="register-password"
                type="password"
                required
                minLength={isLogin ? undefined : 8}
                autoComplete={isLogin ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isLogin ? "Enter your password" : "At least 8 characters"}
                className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100"
              />
            </div>

            {isLogin && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => router.push("/forget")}
                  className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <div className="space-y-2">
              <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={useEmailCaptcha}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    setUseEmailCaptcha(enabled);
                    setCaptchaToken(null);
                    setCaptchaError("");
                    setError("");
                    if (enabled) {
                      setCaptchaWidgetKey((key) => key + 1);
                    }
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600"
                />
                <span>Show the security check for email and password</span>
              </label>

              {useEmailCaptcha && (
                <>
                  {siteKey ? (
                    <AuthCaptcha
                      siteKey={siteKey}
                      widgetKey={captchaWidgetKey}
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
                        }}
                        className="text-sm font-semibold text-blue-600 underline dark:text-blue-400"
                      >
                        Retry verification
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {error && (
              <div
                className="space-y-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                role="alert"
              >
                <p className="break-words whitespace-pre-wrap">{error}</p>
                {errorHint && (
                  <p className="text-xs leading-relaxed opacity-90">
                    {errorHint}
                  </p>
                )}
              </div>
            )}

            {message && (
              <p className="text-sm text-green-600 dark:text-green-400" role="status">
                {message}
              </p>
            )}

            <button
              type="submit"
              disabled={
                loading ||
                !siteKey ||
                !useEmailCaptcha ||
                !captchaToken
              }
              className="w-full rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-[#101827]"
            >
              {loading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Please wait...
                </span>
              ) : isLogin ? (
                "Sign in with email"
              ) : (
                "Create account"
              )}
            </button>
          </form>

          <div className="my-5 flex items-center gap-4">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
            <span className="text-xs font-medium text-slate-400">OR</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={loading}
            className="flex min-h-11 w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:hover:bg-slate-900"
          >
            <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.72 7.18l7.3 5.66c4.25-3.92 6.46-9.7 6.46-17.31Z"/>
              <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.86.92 7.52 2.56 10.78l7.97-6.19Z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.3-5.66c-2.03 1.36-4.62 2.16-8.6 2.16-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 43.62 14.62 48 24 48Z"/>
            </svg>
            Continue with Google
          </button>
        </section>

        <p className="mt-6 text-center text-sm text-slate-500 dark:text-slate-400">
          {isLogin ? "New to Buzaid?" : "Already have an account?"}{" "}
          <button
            type="button"
            onClick={() => {
              setIsLogin((current) => !current);
              setError("");
              setMessage("");
              setCaptchaToken(null);
              setCaptchaError("");
              setUseEmailCaptcha(false);
              setCaptchaWidgetKey((key) => key + 1);
            }}
            className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
          >
            {isLogin ? "Create account" : "Sign in"}
          </button>
        </p>

        <p className="mt-8 text-center text-xs text-gray-500 dark:text-gray-400">
          By continuing, you agree to Buzaid&apos;s Terms of Service
          and Privacy Policy.
        </p>

      </div>
    </main>
  );
}
