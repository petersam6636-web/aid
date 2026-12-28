"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, LoaderCircle, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { postQueueServiceApproval } from "@/lib/queue/approval";
import { getFriendlyErrorMessage } from "@/lib/errors";

export default function QRCodeServeForm({
  projectId,
}: {
  projectId: string;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [customerName, setCustomerName] = useState("");
  const [pin, setPin] = useState("");
  const [queueCode, setQueueCode] = useState("");
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [cancelConfirmationOpen, setCancelConfirmationOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [served, setServed] = useState(false);

  const confirmServe = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { data: queueId, error: serveError } = await supabase.rpc(
        "serve_queue_from_qr",
        {
          p_project_id: projectId,
          p_customer_name: customerName,
          p_pin: pin,
          p_queue_code: queueCode,
        },
      );
      if (serveError) throw serveError;
      if (!queueId) throw new Error("The queue entry could not be served.");

      await postQueueServiceApproval({
        action: "qr_serve_notify",
        queueId,
        projectId,
        customerName,
        pin,
        queueCode,
      }).catch((notifyError: unknown) => {
        console.error("Could not send QR served chat message:", notifyError);
      });

      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
      setConfirmationOpen(false);
      setServed(true);
      window.setTimeout(() => router.replace("/home"), 1_600);
    } catch (serveError) {
      setConfirmationOpen(false);
      setError(
        getFriendlyErrorMessage(
          serveError,
          "The customer could not be verified and served. Please check the details and try again.",
          "QRCodeServeForm",
        ),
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
                Enter the name, 6-digit PIN and queue code for this queue. No
                business account sign-in is needed.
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
              disabled={
                busy ||
                !customerName.trim() ||
                pin.length !== 6 ||
                queueCode.length !== 6
              }
              className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShieldCheck size={15} />
              Continue
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setCancelConfirmationOpen(true)}
              className="inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          </form>
        </section>
      )}

      {confirmationOpen && (
        <div className="fixed inset-0 z-[250] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="qr-serve-confirm-title"
            className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_24px_80px_rgba(15,23,42,0.28)] dark:border-slate-700 dark:bg-[#101827] dark:shadow-[0_24px_80px_rgba(0,0,0,0.55)] sm:p-6"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-blue-100 bg-blue-50 text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-300">
                <ShieldCheck size={20} />
              </span>
              <div className="min-w-0">
                <h2
                  id="qr-serve-confirm-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  Confirm service
                </h2>
                <p className="mt-1 text-sm leading-5 text-slate-600 dark:text-slate-300">
                  Verify the details before marking this queue entry as served.
                </p>
              </div>
            </div>
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-[#0B1220]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Customer
              </p>
              <p className="mt-1 break-words text-sm font-semibold text-slate-900 dark:text-white">
                {customerName.trim()}
              </p>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmationOpen(false)}
                className="min-h-11 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Go back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirmServe()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-offset-[#101827]"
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

      {cancelConfirmationOpen && !served && (
        <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="qr-cancel-confirm-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <h2
              id="qr-cancel-confirm-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              Leave queue verification?
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Your queue will not be changed. You can return to the home page.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCancelConfirmationOpen(false)}
                className="min-h-11 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                No, stay
              </button>
              <button
                type="button"
                onClick={() => router.replace("/home")}
                className="min-h-11 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700"
              >
                Yes, go home
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
