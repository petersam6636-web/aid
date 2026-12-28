
"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage, isSessionError } from "@/lib/errors";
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
  RefreshCw,
  Store,
} from "lucide-react";
import { useApp } from "@/lib/useApp";

type Role = "customer" | "user" | "admin";

function getAuthErrorMessage(error: unknown) {
  return getFriendlyErrorMessage(
    error,
    "We couldn't complete sign-in right now. Please try again.",
    "Auth",
  );
}

function getAuthErrorHint(message: string) {
  if (/rate limit|over_email_send_rate_limit|too many/i.test(message)) {
    return "Too many emails were requested recently. Please wait a minute and try again.";
  }
  if (/confirmation email|sending email|smtp/i.test(message)) {
    return "Please wait a moment and try again, or contact support if the email still doesn't arrive.";
  }
  return "";
}

function getCallbackErrorMessage(code: string | null, detail: string | null) {
  if (!code) return "";
  if (detail) {
    return getFriendlyErrorMessage(
      detail,
      "Something went wrong while confirming your account. Please try again.",
      "Auth callback",
    );
  }
  switch (code) {
    case "link_expired":
      return "Your confirmation link has expired or was already used. Sign in or request a new confirmation email.";
    case "invalid_link":
      return "That confirmation link is invalid. Please request a new one.";
    case "missing_code":
      return "The confirmation link was missing verification details. Please request a new email and open the full link.";
    case "authentication":
      return "We could not verify your account link. It may have expired — try signing in or resending the confirmation email.";
    case "not_configured":
      return "Authentication is not configured right now. Please try again later.";
    case "user_not_found":
      return "We could not find your account after confirming. Please sign in again.";
    case "role_fetch":
      return "Your account is confirmed, but we could not load your profile yet. Please sign in.";
    default:
      return "Something went wrong while confirming your account. Please try again.";
  }
}

export default function RegisterPage() {
  const router = useRouter();
  const { setUserId } = useApp();

  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const authPanelRef = useRef<HTMLDivElement>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reason = params.get("reason");
    const callbackError = getCallbackErrorMessage(
      params.get("error"),
      params.get("message"),
    );
    const notice =
      callbackError ||
      (reason === "session_expired"
        ? "Your session has expired. Please sign in again to continue."
        : "");
    if (!notice) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setError(notice);
    });
    return () => {
      active = false;
    };
  }, []);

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

      if (authError) {
        if (
          authError.name === "AuthSessionMissingError" ||
          isSessionError(authError)
        ) {
          if (isSessionError(authError)) {
            await supabase.auth.signOut({ scope: "local" }).catch(() => null);
          }
          return;
        }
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
    setPendingConfirmationEmail("");
    setShowPassword(false);
  }

  async function handleResendConfirmation() {
    const targetEmail = (pendingConfirmationEmail || email).trim();
    if (!targetEmail) {
      setError("Enter your email address first so we can resend the link.");
      return;
    }

    setResending(true);
    setError("");
    setMessage("");

    try {
      const supabase = createClient();
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: targetEmail,
        options: {
          emailRedirectTo: getAuthCallbackUrl(),
        },
      });
      if (resendError) throw resendError;
      setPendingConfirmationEmail(targetEmail);
      setMessage(`A new confirmation email has been sent to ${targetEmail}.`);
    } catch (resendErr) {
      setError(getAuthErrorMessage(resendErr));
    } finally {
      setResending(false);
    }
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
      setError(getAuthErrorMessage(error));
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
        const normalizedEmail = email.trim();
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: getAuthCallbackUrl(),
          },
        });

        if (error) throw error;

        if (
          data.user &&
          Array.isArray(data.user.identities) &&
          data.user.identities.length === 0
        ) {
          setPendingConfirmationEmail(normalizedEmail);
          setError(
            "An account with this email already exists. Try signing in or reset your password.",
          );
          return;
        }

        if (data.user) setUserId(data.user.id);

        if (!data.session) {
          setPendingConfirmationEmail(normalizedEmail);
          setMessage(
            `Account created! Check ${normalizedEmail} to confirm your account. Check your spam folder if you don't see it.`,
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
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-x-hidden bg-[#F8FAFC] px-4 py-5 dark:bg-[#0B1220] sm:px-6 sm:py-8">
      {/* Subtle background ambience */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-28 -top-28 h-80 w-80 rounded-full bg-blue-500/10 blur-3xl dark:bg-blue-600/15" />
        <div className="absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-sky-400/10 blur-3xl dark:bg-blue-500/10" />
      </div>

      <div className="relative z-10 w-full max-w-md lg:max-w-[960px]">
        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-xl shadow-slate-900/5 dark:border-[#253247] dark:bg-[#111C2E] dark:shadow-2xl dark:shadow-black/45 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* Left brand panel (desktop) */}
          <aside className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0B1733] via-[#12337A] to-[#2563EB] p-8 text-white lg:flex">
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
                  width={34}
                  height={34}
                  className="h-full w-full object-contain"
                  priority
                />
              </div>
              <div>
                <p className="text-base font-bold tracking-tight">Buzaid</p>
                <p className="text-xs text-blue-100/80">
                  Business &amp; Queue Platform
                </p>
              </div>
            </div>

            {/* Hero value proposition */}
            <div className="relative my-7">
              <h2 className="text-[26px] font-bold leading-[1.16] tracking-tight">
                Skip the wait.
                <br />
                Manage with ease.
              </h2>
              <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-blue-100/85">
                Discover trusted local services, monitor your queue live, and run
                your business smoothly from one clean workspace.
              </p>

              <div className="mt-6 space-y-2.5">
                <div className="flex items-center gap-3.5 rounded-xl border border-white/12 bg-white/[0.07] px-4 py-3 backdrop-blur-sm">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/30 text-sky-200">
                    <Clock size={17} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Join queues live</p>
                    <p className="text-xs text-blue-100/75">
                      See your position and wait time anywhere
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3.5 rounded-xl border border-white/12 bg-white/[0.07] px-4 py-3 backdrop-blur-sm">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/30 text-sky-200">
                    <BellRing size={17} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Instant alerts</p>
                    <p className="text-xs text-blue-100/75">
                      Get notified for new messages and your turn
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3.5 rounded-xl border border-white/12 bg-white/[0.07] px-4 py-3 backdrop-blur-sm">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/30 text-sky-200">
                    <Store size={17} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Built for businesses</p>
                    <p className="text-xs text-blue-100/75">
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
          <section className="flex flex-col justify-center p-6 sm:p-7 lg:px-9 lg:py-8">
            {/* Compact mobile brand header */}
            <div className="mb-5 flex items-center justify-center gap-2.5 lg:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm dark:border-[#253247]">
                <Image
                  src="/logo.png"
                  alt="Buzaid"
                  width={30}
                  height={30}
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
              className="mx-auto mb-5 flex w-fit items-center gap-1 rounded-xl bg-slate-100 p-1.5 dark:bg-[#0B1220]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={isLogin}
                onClick={() => switchMode(true)}
                className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-all ${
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
                className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-all ${
                  !isLogin
                    ? "bg-white text-slate-900 shadow-sm dark:bg-[#172A46] dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Create account
              </button>
            </div>

            <div ref={authPanelRef}>
              <header className="mb-5">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {isLogin ? "Welcome back" : "Get started with Buzaid"}
                </h1>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {isLogin
                    ? "Sign in with your email or Google account."
                    : "Create your free account in seconds."}
                </p>
              </header>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="register-email"
                    className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300"
                  >
                    Email address
                  </label>
                  <div className="relative mt-1.5">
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
                      className="h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-[#0B1220]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="register-password"
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300"
                    >
                      Password
                    </label>
                    {isLogin && (
                      <Link
                        href="/forget"
                        prefetch
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                      >
                        Forgot password?
                      </Link>
                    )}
                  </div>
                  <div className="relative mt-1.5">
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
                      className="h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-11 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-[#0B1220]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#172A46] dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  {!isLogin && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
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
                    className="flex flex-col gap-2 rounded-xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300"
                    role="status"
                  >
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
                      <p>{message}</p>
                    </div>
                    {pendingConfirmationEmail && (
                      <button
                        type="button"
                        onClick={() => void handleResendConfirmation()}
                        disabled={resending}
                        className="ml-6 inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-green-800 underline underline-offset-2 hover:text-green-900 disabled:opacity-60 dark:text-green-200 dark:hover:text-white"
                      >
                        {resending ? (
                          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw size={12} aria-hidden="true" />
                        )}
                        {resending ? "Resending..." : "Resend confirmation email"}
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#111C2E]"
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

              <div className="my-4 flex items-center gap-3">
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
                className="flex min-h-[42px] w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:border-slate-300 hover:bg-slate-50 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:hover:border-slate-600 dark:hover:bg-[#172A46]"
              >
                <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.72 7.18l7.3 5.66c4.25-3.92 6.46-9.7 6.46-17.31Z" />
                  <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.86.92 7.52 2.56 10.78l7.97-6.19Z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.3-5.66c-2.03 1.36-4.62 2.16-8.6 2.16-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 43.62 14.62 48 24 48Z" />
                </svg>
                Continue with Google
              </button>

              <p className="mt-5 text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                By continuing, you agree to Buzaid&apos;s Terms of Service and
                Privacy Policy.
              </p>
            </div>
          </section>
        </div>

        <p className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400 lg:hidden">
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
