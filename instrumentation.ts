/**
 * Next.js server startup hook.
 *
 * Initializes the centralized 7-key GERMINI key manager in the background when
 * the Node.js server boots — completely independent of user login, navigation,
 * or opening the ChatPage. Never performs live test API calls at startup.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  try {
    const { initializeGerminiManagerInBackground } = await import(
      "@/lib/ai/germini-manager"
    );
    initializeGerminiManagerInBackground();
  } catch (error) {
    // Never block or crash server startup if optional initialization fails.
    console.warn("[BuzaidAI] background_init_skipped", {
      reason: error instanceof Error ? error.name : "unknown_error",
    });
  }
}
