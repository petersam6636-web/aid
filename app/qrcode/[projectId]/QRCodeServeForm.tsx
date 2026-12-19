"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, LoaderCircle, ShieldCheck } from "lucide-react";
import { cleanupServedQueue } from "@/lib/queue/served-cleanup";
import { postQueueServiceApproval } from "@/lib/queue/approval";

export default function QRCodeServeForm({
  projectId,
}: {
  projectId: string;
}) {
  const router = useRouter();
  const [customerName, setCustomerName] = useState("");
  const [pin, setPin] = useState("");
  const [queueCode, setQueueCode] = useState("");
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [served, setServed] = useState(false);

  const confirmServe = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await postQueueServiceApproval({
        action: "manual_serve",
        projectId,
        customerName,
        pin,
        queueCode,
      });
      if (
        result.status !== "served" ||
        !result.queueId ||
        !result.projectId ||
        !result.userId ||
        !result.queueCode
      ) {
        throw new Error("The queue service did not return verification details.");
      }

      void cleanupServedQueue({
        queue_id: result.queueId,
        project_id: result.projectId,
        queue_code: result.queueCode,
        user_id: result.userId,
      }).catch((cleanupError: unknown) => {
        console.error("Could not clean up the served queue:", cleanupError);
      });
      setConfirmationOpen(false);
      setServed(true);
      window.setTimeout(() => router.replace("/home"), 1_600);
    } catch (serveError) {
      console.error("Could not verify and serve the customer:", serveError);
      setConfirmationOpen(false);
      setError(
        serveError instanceof Error
          ? serveError.message
          : "The customer could not be verified and served.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-8 dark:bg-[#0B1220]">
      {served ? (
        <section
          role="status"
          aria-live="polite"
          className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-9 text-center shadow-xl dark:border-slate-700 dark:bg-[#101827]"
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
            <Check size={28} />
          </span>
          <h1 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
            Successfully served
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {customerName.trim()} has been verified and moved to queue history.
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Returning home…
          </p>
        </section>
      ) : (
        <section className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-[#101827] sm:p-6">
          <div className="mb-5 flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              <ShieldCheck size={19} />
            </span>
            <div>
              <h1 className="font-bold text-slate-900 dark:text-white">
                QR queue verification
              </h1>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                Verify the customer&apos;s name, 6-digit PIN and queue code.
              </p>
            </div>
          </div>

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              setError(null);
              setConfirmationOpen(true);
            }}
          >
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Customer name
              </span>
              <input
                type="text"
                autoComplete="off"
                required
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  6-digit PIN
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  required
                  value={pin}
                  onChange={(event) =>
                    setPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-center font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Queue code
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  required
                  value={queueCode}
                  onChange={(event) =>
                    setQueueCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-center font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
              </label>
            </div>
            {error && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700 dark:bg-red-500/10 dark:text-red-200"
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || !customerName.trim() || pin.length !== 6 || queueCode.length !== 6}
              className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShieldCheck size={15} />
              Continue
            </button>
          </form>
        </section>
      )}

      {confirmationOpen && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="qr-serve-confirm-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <h2
              id="qr-serve-confirm-title"
              className="font-bold text-slate-900 dark:text-white"
            >
              Serve this customer?
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Confirm that {customerName.trim()} has been verified and served.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmationOpen(false)}
                className="min-h-10 rounded-xl px-4 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                No, go back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirmServe()}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Check size={15} />
                )}
                Yes, serve
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
