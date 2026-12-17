
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getSafeCustomerRedirect } from "@/lib/auth/customer-redirect";
import { Loader2 } from "lucide-react";
import { useApp } from "@/lib/useApp";

type Role = "customer" | "user" | "admin";

export default function RegisterPage() {
  const router = useRouter();
  const { setUserId } = useApp();

  const [isLogin, setIsLogin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isCheckingRole, setIsCheckingRole] = useState(true);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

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

      if (!user) {
        if (active) setIsCheckingRole(false);
        return;
      }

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

      if (active) setIsCheckingRole(false);
    };

    void checkCurrentUserRole().catch((checkError: unknown) => {
      if (!active) return;
      setError(
        checkError instanceof Error
          ? checkError.message
          : "Could not verify your account role.",
      );
      setIsCheckingRole(false);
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
        const { data, error } =
          await supabase.auth.signInWithPassword({
            email,
            password,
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
            email,
            password,
            options: {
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
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }

  if (isCheckingRole) {
    return (
      <main
        className="flex min-h-screen items-center justify-center px-5 py-12"
        role="status"
      >
        <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 size={18} className="animate-spin text-blue-600" />
          Checking your account...
        </div>
      </main>
    );
  }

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

        <div className="flex gap-5 mb-7 text-sm">
          <button
            type="button"
            onClick={() => {
              setIsLogin(false);
              setError("");
              setMessage("");
            }}
            className={`pb-2 ${
              !isLogin
                ? "border-b-2 border-blue-600 font-semibold"
                : "text-gray-500"
            }`}
          >
            Create account
          </button>

          <button
            type="button"
            onClick={() => {
              setIsLogin(true);
              setError("");
              setMessage("");
            }}
            className={`pb-2 ${
              isLogin
                ? "border-b-2 border-blue-600 font-semibold"
                : "text-gray-500"
            }`}
          >
            Sign in
          </button>
        </div>

        <button
          type="button"
          onClick={handleGoogle}
          disabled={loading}
          className="w-full flex items-center justify-center gap-3 py-3 text-sm font-medium hover:bg-gray-100 dark:hover:bg-gray-900 rounded-lg transition disabled:opacity-50"
        >
          <svg viewBox="0 0 48 48" className="w-5 h-5">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.72 7.18l7.3 5.66c4.25-3.92 6.46-9.7 6.46-17.31Z"/>
            <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.86.92 7.52 2.56 10.78l7.97-6.19Z"/>
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.3-5.66c-2.03 1.36-4.62 2.16-8.6 2.16-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 43.62 14.62 48 24 48Z"/>
          </svg>
          Continue with Google
        </button>

        <div className="flex items-center gap-4 my-7">
          <div className="h-px bg-gray-200 dark:bg-gray-800 flex-1" />
          <span className="text-xs text-gray-400">OR</span>
          <div className="h-px bg-gray-200 dark:bg-gray-800 flex-1" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">

          <div>
            <label className="text-sm font-medium">
              Email address
            </label>

            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full mt-2 py-3 bg-transparent outline-none border-b border-gray-200 dark:border-gray-800 focus:border-blue-600 text-sm"
            />
          </div>

          <div>
            <label className="text-sm font-medium">
              Password
            </label>

            <input
              type="password"
              required
              minLength={6}
              autoComplete={isLogin ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full mt-2 py-3 bg-transparent outline-none border-b border-gray-200 dark:border-gray-800 focus:border-blue-600 text-sm"
            />
          </div>

          {isLogin && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => router.push("/forget")}
                className="text-sm text-blue-600 hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}

          {error && (
            <p className="text-sm text-red-500">{error}</p>
          )}

          {message && (
            <p className="text-sm text-green-600">{message}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-lg py-3 text-sm font-semibold flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Please wait...
              </>
            ) : isLogin ? (
              "Sign in"
            ) : (
              "Create account"
            )}
          </button>
        </form>

        <p className="text-center text-xs text-gray-500 mt-9">
          By continuing, you agree to Buzaid&apos;s Terms of Service
          and Privacy Policy.
        </p>

      </div>
    </main>
  );
}
