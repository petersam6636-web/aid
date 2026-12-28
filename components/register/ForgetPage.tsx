"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage } from "@/lib/errors";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  RefreshCw,
} from "lucide-react";

const RECOVERY_STEPS = [
  {
    number: "01",
    title: "Enter your email",
    description: "We will verify your Buzaid account.",
  },
  {
    number: "02",
    title: "Open the reset link",
    description: "Follow the secure link sent to your inbox.",
  },
  {
    number: "03",
    title: "Choose a new password",
    description: "Set a strong password and sign back in.",
  },
] as const;

export default function ForgetPage() {
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const activeStepIndex = recovery ? 2 : emailSent ? 1 : 0;
  const hasMinLength = password.length >= 8;
  const passwordsMatch =
    confirmPassword.length > 0 && password === confirmPassword;

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const animation = panelRef.current?.animate(
      [
        { opacity: 0.72, transform: "translateY(4px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 180, easing: "ease-out" },
    );

    return () => animation?.cancel();
  }, [recovery, emailSent]);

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
            setEmailSent(false);
            setError("");
            setMessage("");
          }
        });
        unsubscribe = () => data.subscription.unsubscribe();

        return supabase.auth
          .getSession()
          .then(({ data: sessionData, error: sessionError }) => {
            if (!active) return;
            if (sessionError) {
              setError(
                getFriendlyErrorMessage(
                  sessionError,
                  "Your reset link may have expired. Please request a new one.",
                  "ForgetPageSession",
                ),
              );
            } else if (sessionData.session) {
              setRecovery(true);
            }
          });
      })
      .catch((clientError: unknown) => {
        if (active) {
          setError(
            getFriendlyErrorMessage(
              clientError,
              "Authentication is currently unavailable. Please try again shortly.",
              "ForgetPageInit",
            ),
          );
        }
      });

    return () => {
      active = false;
      supabaseRef.current = null;
      unsubscribe?.();
    };
  }, []);

  async function sendResetEmail(targetEmail: string) {
    const supabase = supabaseRef.current;
    if (!supabase) {
      throw new Error(
        "Authentication is currently unavailable. Please refresh and try again.",
      );
    }

    const { error: resetError } = await supabase.auth.resetPasswordForEmail(
      targetEmail,
      {
        redirectTo: `${window.location.origin}/forget`,
      },
    );

    if (resetError) throw resetError;
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    setError("");
    setMessage("");

    if (recovery) {
      if (password.length < 8) {
        setError("Password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match. Please check and try again.");
        return;
      }
    }

    setLoading(true);

    try {
      const supabase = supabaseRef.current;
      if (!supabase) {
        throw new Error(
          "Authentication is currently unavailable. Please refresh and try again.",
        );
      }

      if (recovery) {
        const { error: updateError } = await supabase.auth.updateUser({
          password,
        });

        if (updateError) throw updateError;

        setMessage("Your password has been updated. Redirecting to sign in...");
        setTimeout(() => router.replace("/register"), 1200);
      } else {
        const normalizedEmail = email.trim();
        if (!normalizedEmail) {
          setError("Please enter your email address.");
          return;
        }
        await sendResetEmail(normalizedEmail);
        setEmail(normalizedEmail);
        setEmailSent(true);
        setMessage("Password reset instructions have been sent to your email.");
      }
    } catch (err) {
      setError(
        getFriendlyErrorMessage(
          err,
          "We couldn't update your password right now. Please try again.",
          "Password reset",
        ),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    const normalizedEmail = email.trim();
    if (!normalizedEmail) return;

    setResending(true);
    setError("");
    setMessage("");

    try {
      await sendResetEmail(normalizedEmail);
      setMessage("A new reset link has been sent to your inbox.");
    } catch (err) {
      setError(
        getFriendlyErrorMessage(
          err,
          "We couldn't resend the reset link right now. Please try again.",
          "Password reset resend",
        ),
      );
    } finally {
      setResending(false);
    }
  }

  function handleChangeEmail() {
    setEmailSent(false);
    setError("");
    setMessage("");
  }

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-x-hidden bg-[#F8FAFC] px-4 py-5 dark:bg-[#0B1220] sm:px-6 sm:py-8">
      {/* Subtle background ambience matching /register */}
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden"
        aria-hidden="true"
      >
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
            <div
              className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full border border-white/10"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-sky-400/20 blur-3xl"
              aria-hidden="true"
            />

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

            {/* Recovery guide */}
            <div className="relative my-7">
              <h2 className="text-[26px] font-bold leading-[1.18] tracking-tight text-balance">
                Recover access to your account.
              </h2>
              <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-blue-100/85">
                Resetting your password takes less than a minute so you can get
                back to your queues and workspace.
              </p>

              <ol className="mt-7 space-y-4">
                {RECOVERY_STEPS.map((step, index) => {
                  const isComplete = index < activeStepIndex;
                  const isActive = index === activeStepIndex;

                  return (
                    <li
                      key={step.number}
                      className={`flex items-start gap-3.5 transition-opacity ${
                        isActive || isComplete ? "opacity-100" : "opacity-65"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums transition-colors ${
                          isComplete
                            ? "bg-white text-blue-700"
                            : isActive
                              ? "bg-blue-500/40 text-white ring-1 ring-white/45"
                              : "bg-white/10 text-blue-100"
                        }`}
                      >
                        {isComplete ? (
                          <Check size={15} strokeWidth={2.5} aria-hidden="true" />
                        ) : (
                          step.number
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold leading-snug text-white">
                          {step.title}
                        </p>
                        <p className="mt-0.5 text-xs leading-relaxed text-blue-100/80">
                          {step.description}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <p className="relative text-xs text-blue-100/70">
              Need help? Use the email registered with your Buzaid account.
            </p>
          </aside>

          {/* Right recovery panel */}
          <section className="flex flex-col justify-center p-6 sm:p-8 lg:px-10 lg:py-9">
            {/* Compact mobile brand header */}
            <div className="mb-6 flex items-center justify-between lg:hidden">
              <div className="flex items-center gap-2.5">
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

              <Link
                href="/register"
                prefetch
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#172A46] dark:hover:text-white"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                Sign in
              </Link>
            </div>

            {/* Desktop back link */}
            <div className="mb-6 hidden lg:block">
              <Link
                href="/register"
                prefetch
                className="group inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-500 transition hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
              >
                <ArrowLeft
                  size={15}
                  className="transition-transform group-hover:-translate-x-0.5"
                  aria-hidden="true"
                />
                Back to sign in
              </Link>
            </div>

            <div ref={panelRef}>
              {/* Header icon & copy */}
              <header className="mb-6">
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                  {recovery ? (
                    <KeyRound size={21} aria-hidden="true" />
                  ) : emailSent ? (
                    <MailCheck size={21} aria-hidden="true" />
                  ) : (
                    <Mail size={21} aria-hidden="true" />
                  )}
                </div>

                <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance dark:text-white">
                  {recovery
                    ? "Set a new password"
                    : emailSent
                      ? "Check your email"
                      : "Forgot your password?"}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  {recovery ? (
                    "Create a new password with at least 8 characters for your account."
                  ) : emailSent ? (
                    <>
                      We sent a password reset link to{" "}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {email}
                      </span>
                      .
                    </>
                  ) : (
                    "Enter the email linked to your account and we will send you a reset link."
                  )}
                </p>
              </header>

              {/* Post-submit confirmation state */}
              {!recovery && emailSent ? (
                <div className="space-y-4">
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Open the link in that email to choose a new password. If it
                    does not arrive within a minute, check your spam or junk
                    folder.
                  </p>

                  {error && (
                    <div
                      className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                      role="alert"
                    >
                      <AlertCircle
                        size={17}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <p className="break-words">{error}</p>
                    </div>
                  )}

                  {message && (
                    <div
                      className="flex items-start gap-2.5 rounded-xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300"
                      role="status"
                    >
                      <CheckCircle2
                        size={17}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <p>{message}</p>
                    </div>
                  )}

                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleResend()}
                      disabled={resending}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#111C2E]"
                    >
                      {resending ? (
                        <>
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                          Sending...
                        </>
                      ) : (
                        <>
                          <RefreshCw size={15} aria-hidden="true" />
                          Resend reset link
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleChangeEmail}
                      disabled={resending}
                      className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-[#172A46]"
                    >
                      Use a different email
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {!recovery ? (
                    <div>
                      <label
                        htmlFor="forget-email"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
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
                          id="forget-email"
                          type="email"
                          required
                          autoComplete="email"
                          autoCapitalize="none"
                          spellCheck={false}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com"
                          className="h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-[#0B1220]"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label
                          htmlFor="forget-new-password"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          New password
                        </label>
                        <div className="relative mt-1.5">
                          <Lock
                            size={16}
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                          />
                          <input
                            id="forget-new-password"
                            type={showPassword ? "text" : "password"}
                            required
                            minLength={8}
                            autoComplete="new-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="At least 8 characters"
                            className="h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-11 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-[#0B1220]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={
                              showPassword ? "Hide password" : "Show password"
                            }
                            className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#172A46] dark:hover:text-slate-200"
                          >
                            {showPassword ? (
                              <EyeOff size={16} />
                            ) : (
                              <Eye size={16} />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="forget-confirm-password"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          Confirm new password
                        </label>
                        <div className="relative mt-1.5">
                          <Lock
                            size={16}
                            aria-hidden="true"
                            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                          />
                          <input
                            id="forget-confirm-password"
                            type={showConfirmPassword ? "text" : "password"}
                            required
                            minLength={8}
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Re-enter your new password"
                            className="h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-11 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:bg-[#0B1220]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowConfirmPassword((prev) => !prev)
                            }
                            aria-label={
                              showConfirmPassword
                                ? "Hide confirm password"
                                : "Show confirm password"
                            }
                            className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#172A46] dark:hover:text-slate-200"
                          >
                            {showConfirmPassword ? (
                              <EyeOff size={16} />
                            ) : (
                              <Eye size={16} />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                        <span
                          className={`inline-flex items-center gap-1.5 ${
                            hasMinLength
                              ? "text-green-700 dark:text-green-400"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          <Check
                            size={13}
                            strokeWidth={2.5}
                            aria-hidden="true"
                          />
                          At least 8 characters
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 ${
                            passwordsMatch
                              ? "text-green-700 dark:text-green-400"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          <Check
                            size={13}
                            strokeWidth={2.5}
                            aria-hidden="true"
                          />
                          Passwords match
                        </span>
                      </div>
                    </>
                  )}

                  {error && (
                    <div
                      className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                      role="alert"
                    >
                      <AlertCircle
                        size={17}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <p className="break-words">{error}</p>
                    </div>
                  )}

                  {message && (
                    <div
                      className="flex items-start gap-2.5 rounded-xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300"
                      role="status"
                    >
                      <CheckCircle2
                        size={17}
                        className="mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                      <p>{message}</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#111C2E]"
                  >
                    {loading ? (
                      <>
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                        Please wait...
                      </>
                    ) : (
                      <>
                        <span>
                          {recovery ? "Update password" : "Send reset link"}
                        </span>
                        <ArrowRight size={16} aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              )}

              <div className="mt-6 border-t border-slate-100 pt-5 text-center dark:border-[#253247]/80">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Remember your password?{" "}
                  <Link
                    href="/register"
                    prefetch
                    className="font-semibold text-blue-600 hover:text-blue-700 hover:underline dark:text-blue-400 dark:hover:text-blue-300"
                  >
                    Sign in
                  </Link>
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
