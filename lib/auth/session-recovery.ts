export const SESSION_EXPIRED_EVENT = "buzaid:session-expired";

const AUTH_ROUTE_PREFIXES = ["/register", "/forget", "/auth"];

const PROTECTED_ROUTE_PREFIXES = [
  "/user",
  "/admin",
  "/profile",
  "/settings",
  "/queue",
  "/history",
  "/indox",
  "/inbox",
];

const ONE_TAP_EXCLUDED_PREFIXES = ["/qrcode", "/share-queue", "/auth", "/forget"];

function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  const normalized = pathname.trim() || "/";
  return prefixes.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

export function isAuthRoute(pathname: string): boolean {
  return matchesPrefix(pathname, AUTH_ROUTE_PREFIXES);
}

export function isProtectedAppRoute(pathname: string): boolean {
  return matchesPrefix(pathname, PROTECTED_ROUTE_PREFIXES);
}

export function shouldShowOneTapOnPath(pathname: string): boolean {
  if (!pathname) return true;
  return !matchesPrefix(pathname, ONE_TAP_EXCLUDED_PREFIXES);
}

export function sanitizeNextPath(rawPath: string | null | undefined): string | null {
  if (!rawPath) return null;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return null;
  }
  if (/[\r\n]/.test(trimmed)) return null;

  const pathOnly = trimmed.split("?")[0]?.split("#")[0] ?? "";
  if (isAuthRoute(pathOnly)) return null;

  return trimmed;
}

export function buildRegisterRedirectUrl({
  reason,
  nextPath,
}: {
  reason?: "session_expired" | "sign_in";
  nextPath?: string | null;
} = {}): string {
  const params = new URLSearchParams();
  if (reason) {
    params.set("reason", reason);
  }
  const safeNext = sanitizeNextPath(nextPath);
  if (safeNext) {
    params.set("next", safeNext);
  }
  const query = params.toString();
  return query ? `/register?${query}` : "/register";
}

export function dispatchSessionExpired(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

export async function createOneTapNonce(): Promise<{
  rawNonce: string;
  hashedNonce: string;
}> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const rawNonce = Array.from(randomBytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

  const encoded = new TextEncoder().encode(rawNonce);
  const digestBuffer = await crypto.subtle.digest("SHA-256", encoded);
  const hashedNonce = Array.from(new Uint8Array(digestBuffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

  return { rawNonce, hashedNonce };
}
