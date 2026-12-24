
"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getSafeCustomerRedirect } from "@/lib/auth/customer-redirect";
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Store,
} from "lucide-react";
import { useApp } from "@/lib/useApp";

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
  return "";
}

export default function RegisterPage() {
  const router = useRouter();
  const { setUserId } = useApp();

  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const authPanelRef = useRef<HTMLDivElement>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const animation = authPanelRef.current?.animate(
      [
        { opacity: 0.7, transform: "translateY(4px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 180, easing: "ease-out" },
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

  function switchMode(loginMode: boolean) {
    if (loginMode === isLogin) return;
    setIsLogin(loginMode);
    setError("");
    setMessage("");
    setShowPassword(false);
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

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const supabase = createClient();

      if (isLogin) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) throw error;

        setUserId(data.user.id);

        const { data: roleData, error: roleError } = await supabase
          .from("roles")
          .select("role")
          .eq("user_id", data.user.id)
          .single();

        if (roleError) throw roleError;

        redirectUser(roleData.role as Role, data.user.id);
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: getAuthCallbackUrl(),
          },
        });

        if (error) throw error;

        if (data.user) setUserId(data.user.id);

        if (!data.session) {
          setMessage(
            "Account created! Please check your email to confirm your account.",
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
    }
  }

  const errorHint = getAuthErrorHint(error);

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-x-hidden bg-[#F8FAFC] px-4 py-4 dark:bg-[#0B1220] sm:px-6 sm:py-6">
      {/* Subtle background ambience */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-28 -top-28 h-80 w-80 rounded-full bg-blue-500/10 blur-3xl dark:bg-blue-600/15" />
        <div className="absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-sky-400/10 blur-3xl dark:bg-blue-500/10" />
      </div>

      <div className="relative z-10 w-full max-w-md lg:max-w-[920px]">
        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-xl shadow-slate-900/5 dark:border-[#253247] dark:bg-[#111C2E] dark:shadow-2xl dark:shadow-black/45 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* Left brand panel (desktop) */}
          <aside className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0B1733] via-[#12337A] to-[#2563EB] p-7 text-white lg:flex">
            <div
              className="pointer-events-none absolute inset-0 opacity-[0.07]"
              style={{
                backgroundImage:
                  "radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)",
                backgroundSize: "24px 24px",
              }}
              aria-hidden="true"
            />
            <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full border border-white/10" aria-hidden="true" />
            <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-sky-400/20 blur-3xl" aria-hidden="true" />

            {/* Brand mark */}
            <div className="relative flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white p-1.5 shadow-lg shadow-slate-950/20">
                <Image
                  src="/logo.png"
                  alt="Buzaid"
                  width={32}
                  height={32}
                  className="h-full w-full object-contain"
                  priority
                />
              </div>
              <div>
                <p className="text-base font-bold tracking-tight">Buzaid</p>
                <p className="text-[11px] text-blue-100/80">
                  Business &amp; Queue Platform
                </p>
              </div>
            </div>

            {/* Hero value proposition */}
            <div className="relative my-5">
              <h2 className="text-2xl font-bold leading-[1.18] tracking-tight">
                Skip the wait.
                <br />
                Manage with ease.
              </h2>
              <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-blue-100/85">
                Discover trusted local services, monitor your queue live, and run
                your business smoothly from one clean workspace.
              </p>

              <div className="mt-5 space-y-2">
                <div className="flex items-center gap-3 rounded-xl border border-white/12 bg-white/[0.07] px-3.5 py-2.5 backdrop-blur-sm">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/30 text-sky-200">
                    <Clock size={16} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold">Join queues live</p>
                    <p className="text-[11px] text-blue-100/75">
                      See your position and wait time anywhere
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-xl border border-white/12 bg-white/[0.07] px-3.5 py-2.5 backdrop-blur-sm">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/30 text-sky-200">
                    <BellRing size={16} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold">Instant alerts</p>
                    <p className="text-[11px] text-blue-100/75">
                      Get notified for new messages and your turn
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 rounded-xl border border-white/12 bg-white/[0.07] px-3.5 py-2.5 backdrop-blur-sm">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/30 text-sky-200">
                    <Store size={16} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold">Built for businesses</p>
                    <p className="text-[11px] text-blue-100/75">
                      Services, customers, queues &amp; sales in one place
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <p className="relative text-xs text-blue-100/70">
              Connecting salons, clinics, repair shops &amp; local services.
            </p>
          </aside>

          {/* Right authentication panel */}
          <section className="flex flex-col justify-center p-5 sm:p-6 lg:px-8 lg:py-6">
            {/* Compact mobile brand header */}
            <div className="mb-4 flex items-center justify-center gap-2 lg:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm dark:border-[#253247]">
                <Image
                  src="/logo.png"
                  alt="Buzaid"
                  width={28}
                  height={28}
                  className="h-full w-full object-contain"
                  priority
                />
              </div>
              <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Buzaid
              </span>
            </div>

            {/* Segmented mode switcher */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="mx-auto mb-4 grid w-full max-w-[270px] grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-[#0B1220]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={isLogin}
                onClick={() => switchMode(true)}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all sm:text-[13px] ${
                  isLogin
                    ? "bg-white text-slate-900 shadow-sm dark:bg-[#172A46] dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={!isLogin}
                onClick={() => switchMode(false)}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all sm:text-[13px] ${
                  !isLogin
                    ? "bg-white text-slate-900 shadow-sm dark:bg-[#172A46] dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Create account
              </button>
            </div>

            <div ref={authPanelRef}>
              <header className="mb-4">
                <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                  {isLogin ? "Welcome back" : "Get started with Buzaid"}
                </h1>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 sm:text-sm">
                  {isLogin
                    ? "Sign in with your email or Google account."
                    : "Create your free account in seconds."}
                </p>
              </header>

              <form onSubmit={handleSubmit} className="space-y-3">
                <div>
                  <label
                    htmlFor="register-email"
                    className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300"
                  >
                    Email address
                  </label>
                  <div className="relative mt-1">
                    <Mail
                      size={16}
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                    />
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
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-[#0B1220]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="register-password"
                      className="block text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300"
                    >
                      Password
                    </label>
                    {isLogin && (
                      <button
                        type="button"
                        onClick={() => router.push("/forget")}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1">
                    <Lock
                      size={16}
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                    />
                    <input
                      id="register-password"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={isLogin ? undefined : 8}
                      autoComplete={isLogin ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        isLogin ? "Enter your password" : "At least 8 characters"
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-11 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-[#0B1220]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#172A46] dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  {!isLogin && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Use at least 8 characters for a stronger password.
                    </p>
                  )}
                </div>

                {error && (
                  <div
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                    role="alert"
                  >
                    <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 space-y-1">
                      <p className="break-words whitespace-pre-wrap">{error}</p>
                      {errorHint && (
                        <p className="text-xs leading-relaxed opacity-90">
                          {errorHint}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {message && (
                  <div
                    className="flex items-start gap-2.5 rounded-xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300"
                    role="status"
                  >
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <p>{message}</p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#111C2E]"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Please wait...
                    </>
                  ) : (
                    <>
                      <span>{isLogin ? "Sign in" : "Create account"}</span>
                      <ArrowRight size={16} aria-hidden="true" />
                    </>
                  )}
                </button>
              </form>

              <div className="my-3.5 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-[#253247]" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  or
                </span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-[#253247]" />
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                className="flex min-h-10 w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:hover:border-slate-600 dark:hover:bg-[#172A46]"
              >
                <svg viewBox="0 0 48 48" className="h-[18px] w-[18px] shrink-0" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.72 7.18l7.3 5.66c4.25-3.92 6.46-9.7 6.46-17.31Z" />
                  <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.86.92 7.52 2.56 10.78l7.97-6.19Z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.3-5.66c-2.03 1.36-4.62 2.16-8.6 2.16-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 43.62 14.62 48 24 48Z" />
                </svg>
                Continue with Google
              </button>

              <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                By continuing, you agree to Buzaid&apos;s Terms of Service and
                Privacy Policy.
              </p>
            </div>
          </section>
        </div>

        <p className="mt-3.5 text-center text-xs text-slate-500 dark:text-slate-400 lg:hidden">
          {isLogin ? "New to Buzaid?" : "Already have an account?"}{" "}
          <button
            type="button"
            onClick={() => switchMode(!isLogin)}
            className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
          >
            {isLogin ? "Create account" : "Sign in"}
          </button>
        </p>
      </div>
    </main>
  );
}
