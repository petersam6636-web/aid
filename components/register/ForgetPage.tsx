
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
        const { error } =
          await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: `${window.location.origin}/forget`,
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
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full mt-2 py-3 bg-transparent outline-none focus:ring-0 text-sm"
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
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your new password"
                className="w-full mt-2 py-3 bg-transparent outline-none focus:ring-0 text-sm"
              />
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
            className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-lg py-3 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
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
