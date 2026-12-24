"use client";

import { useState } from "react";
import { CheckCircle2, Download, Share, Smartphone, X } from "lucide-react";
import { usePWAInstall } from "@/hooks/usePWAInstall";

type PWAInstallCardProps = {
  embedded?: boolean;
};

export default function PWAInstallCard({ embedded = false }: PWAInstallCardProps) {
  const { ready, isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [installing, setInstalling] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [feedback, setFeedback] = useState("");

  const handleInstallClick = async () => {
    setFeedback("");
    if (isInstallable) {
      setInstalling(true);
      try {
        const result = await install();
        if (result === "accepted") {
          setFeedback("Buzaid is being added to your home screen.");
        } else if (result === "dismissed") {
          setFeedback("Install cancelled. You can install anytime from here.");
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    setShowGuide(true);
  };

  const content = (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3.5">
        {!embedded && (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
            <Smartphone size={20} aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0">
          {!embedded && (
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Install Buzaid app
            </h2>
          )}
          <p className="mt-0.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
            {isInstalled
              ? "Buzaid is already installed on this device for fast, app-like access."
              : "Add Buzaid to your home screen for quicker access, push alerts, and offline support."}
          </p>
          {feedback && (
            <p
              role="status"
              className="mt-2 text-xs font-medium text-blue-600 dark:text-blue-400"
            >
              {feedback}
            </p>
          )}
        </div>
      </div>

      <div className="shrink-0">
        {isInstalled ? (
          <span className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-green-50 px-3.5 text-xs font-semibold text-green-700 dark:bg-green-500/15 dark:text-green-400">
            <CheckCircle2 size={15} aria-hidden="true" />
            Installed
          </span>
        ) : (
          <button
            type="button"
            disabled={!ready || installing}
            onClick={() => void handleInstallClick()}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#111C2E] sm:w-auto"
          >
            <Download size={16} aria-hidden="true" />
            {installing
              ? "Opening prompt..."
              : isInstallable
                ? "Install app"
                : isIOS
                  ? "How to install"
                  : "Install app"}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {embedded ? (
        content
      ) : (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#111C2E] sm:p-5">
          {content}
        </section>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowGuide(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-guide-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#253247] dark:bg-[#111C2E]"
          >
            <header className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="pwa-guide-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  {isIOS
                    ? "Install on iPhone / iPad"
                    : "Install Buzaid on your device"}
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Follow these quick steps to add Buzaid to your home screen.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setShowGuide(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#172A46]"
              >
                <X size={17} aria-hidden="true" />
              </button>
            </header>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700 dark:text-slate-200">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold tabular-nums text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                    1
                  </span>
                  <span>
                    Tap the{" "}
                    <strong className="inline-flex items-center gap-1 font-semibold">
                      Share <Share size={13} aria-hidden="true" />
                    </strong>{" "}
                    button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold tabular-nums text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold tabular-nums text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                    3
                  </span>
                  <span>
                    Tap <strong>Add</strong> to launch Buzaid like a native app.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700 dark:text-slate-200">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold tabular-nums text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                    1
                  </span>
                  <span>
                    Open your browser menu (<strong>⋮</strong> on Android or the
                    install icon in the address bar on Chrome / Edge).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold tabular-nums text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                    2
                  </span>
                  <span>
                    Select <strong>Install app</strong> or{" "}
                    <strong>Add to Home screen</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-slate-100 text-sm font-semibold text-slate-800 transition hover:bg-slate-200 dark:bg-[#172A46] dark:text-slate-100 dark:hover:bg-[#1e3557]"
            >
              Got it
            </button>
          </section>
        </div>
      )}
    </>
  );
}
