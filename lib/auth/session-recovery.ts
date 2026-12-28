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
