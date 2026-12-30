export type AppErrorKind =
  | "session"
  | "network"
  | "timeout"
  | "rate_limit"
  | "permission"
  | "not_found"
  | "conflict"
  | "validation"
  | "upload"
  | "unavailable"
  | "unknown";

export type AppErrorDetails = {
  kind: AppErrorKind;
  title: string;
  message: string;
  isSessionError: boolean;
};

const DEFAULT_FALLBACK =
  "Something went wrong on our side. Please try again in a moment.";

const SESSION_EXPIRED_MESSAGE =
  "Your session has expired or is no longer valid. Please sign out and log in again to continue.";

const TECHNICAL_PATTERNS = [
  /\b(PGRST\d+|SQLSTATE|postgres(?:ql)?|supabase|cloudinary|firebase|firestore|vercel|turbopack|next\.js|nextjs|prisma|drizzle)\b/i,
  /\b(syntax error|relation ".+" does not exist|column ".+" does not exist|violates .+ constraint|duplicate key value|row-level security|permission denied for (?:table|schema|function|sequence|relation)|invalid input syntax|null value in column)\b/i,
  /\b(jwt|jws|bad_jwt|invalid_claim|session_not_found|refresh_token_not_found|authsessionmissingerror|bearer token|authorization header|service[_ ]role|secret[_ ]key|api[_ ]key|env(?:ironment)? variable|next_public_|smtp|dashboard\s*>|stack trace|at\s+\w+\s+\(|internal server error|bad gateway|gateway timeout)\b/i,
  /\b(typeerror|referenceerror|syntaxerror|rangeerror|urierror|aborterror|fetcherror|chunkloaderror|hydration)\b/i,
  /\b(code|details|hint):\s*/i,
  /\{[\s\S]*".+":[\s\S]*\}/,
  /https?:\/\/\S+/i,
  /\b[0-9]{2}[A-Z0-9]{3}\b/, // SQLSTATE codes like 23505, 42501, 22P02
  /\bECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ERR_NETWORK\b/i,
  /failed to fetch|load failed|networkerror/i,
  /\bundefined is not|cannot read propert|is not a function|is not iterable\b/i,
  /not configured/i,
];

const SESSION_ERROR_PATTERN =
  /\b(jwt|jws|bad_jwt|invalid jwt|missing jwt|jwt expired|jwt malformed|invalid_claim|missing authorization|no authorization header|session expired|session_not_found|session missing|auth session missing|authsessionmissingerror|refresh_token_not_found|invalid refresh token|token expired|token has expired|invalid_grant|not authenticated|unauthorized|please sign in)\b/i;

const SESSION_ERROR_CODES = new Set([
  "PGRST301",
  "PGRST302",
  "PGRST303",
  "SESSION_NOT_FOUND",
  "SESSION_EXPIRED",
  "BAD_JWT",
  "REFRESH_TOKEN_NOT_FOUND",
  "INVALID_JWT",
]);

function extractRawError(error: unknown): {
  message: string;
  code: string;
  status: number | null;
} {
  if (typeof error === "string") {
    return { message: error.trim(), code: "", status: null };
  }

  if (error instanceof Error) {
    const withMeta = error as Error & { code?: unknown; status?: unknown };
    return {
      message: `${error.name ? `${error.name}: ` : ""}${error.message || ""}`.trim(),
      code:
        typeof withMeta.code === "string" || typeof withMeta.code === "number"
          ? String(withMeta.code)
          : "",
      status: typeof withMeta.status === "number" ? withMeta.status : null,
    };
  }

  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    const rawMessage =
      typeof record.message === "string"
        ? record.message.trim()
        : typeof record.error_description === "string"
          ? record.error_description.trim()
          : typeof record.error === "string"
            ? record.error.trim()
            : "";
    const rawName = typeof record.name === "string" ? record.name.trim() : "";
    const code =
      typeof record.code === "string" || typeof record.code === "number"
        ? String(record.code)
        : "";
    const status =
      typeof record.status === "number"
        ? record.status
        : typeof record.statusCode === "number"
          ? record.statusCode
          : null;
    return {
      message:
        rawName && rawName !== "Error" && !rawMessage.includes(rawName)
          ? `${rawName}: ${rawMessage}`.trim()
          : rawMessage,
      code,
      status,
    };
  }

  return { message: "", code: "", status: null };
}

function stripGenericErrorPrefix(message: string): string {
  return message
    .replace(
      /^(Error|AuthApiError|PostgrestError|ChatStreamError|GerminiPoolError|StreamError):\s*/i,
      "",
    )
    .trim();
}

function isTechnicalMessage(message: string): boolean {
  if (!message) return true;
  if (message.length > 200) return true;
  if (message.includes("\n")) return true;
  return TECHNICAL_PATTERNS.some((pattern) => pattern.test(message));
}

export function isSessionExpiredMessage(message: string | null | undefined): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    SESSION_ERROR_PATTERN.test(lower) ||
    /sign out and log in again|sign in again to continue|session has expired/.test(
      lower,
    )
  );
}

export function isSessionError(error: unknown): boolean {
  if (!error) return false;
  const { message, code, status } = extractRawError(error);
  const upperCode = code.toUpperCase();
  return (
    status === 401 ||
    SESSION_ERROR_CODES.has(upperCode) ||
    SESSION_ERROR_PATTERN.test(message) ||
    isSessionExpiredMessage(message)
  );
}

export function getAppErrorDetails(
  error: unknown,
  fallback: string = DEFAULT_FALLBACK,
  context?: string,
): AppErrorDetails {
  if (context && error) {
    console.error(`[${context}]`, error);
  }

  const { message: rawMessage, code, status } = extractRawError(error);
  const message = stripGenericErrorPrefix(rawMessage);
  const lower = message.toLowerCase();
  const upperCode = code.toUpperCase();

  // Offline / connection errors
  if (
    /failed to fetch|networkerror|load failed|network request failed|econnrefused|enotfound|eai_again|err_network|offline/.test(
      lower,
    ) ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  ) {
    return {
      kind: "network",
      title: "Connection issue",
      message:
        "We couldn't connect right now. Please check your internet connection and try again.",
      isSessionError: false,
    };
  }

  // Timeout / aborted requests
  if (
    /timeout|timed out|etimedout|aborterror|the operation was aborted/.test(
      lower,
    ) ||
    status === 408 ||
    status === 504
  ) {
    return {
      kind: "timeout",
      title: "Request timed out",
      message: "That took a little too long. Please try again in a moment.",
      isSessionError: false,
    };
  }

  // Rate limiting
  if (
    /rate limit|over_email_send_rate_limit|too many requests|too many attempts/.test(
      lower,
    ) ||
    status === 429
  ) {
    return {
      kind: "rate_limit",
      title: "Please slow down",
      message:
        "Too many attempts right now. Please wait a minute and try again.",
      isSessionError: false,
    };
  }

  // Missing / expired JWT or auth session
  if (
    status === 401 ||
    SESSION_ERROR_CODES.has(upperCode) ||
    SESSION_ERROR_PATTERN.test(rawMessage) ||
    isSessionExpiredMessage(message)
  ) {
    return {
      kind: "session",
      title: "Session expired",
      message: SESSION_EXPIRED_MESSAGE,
      isSessionError: true,
    };
  }

  // Auth-specific friendly messages (non-session)
  if (/invalid login credentials|invalid_credentials|wrong password/.test(lower)) {
    return {
      kind: "validation",
      title: "Check your details",
      message:
        "Your email or password doesn't match. Please double-check and try again.",
      isSessionError: false,
    };
  }
  if (/email not confirmed|email_not_confirmed/.test(lower)) {
    return {
      kind: "validation",
      title: "Email not verified",
      message:
        "Please verify your email address first, then try signing in again.",
      isSessionError: false,
    };
  }
  if (
    /user already registered|already been registered|email already in use|email_exists/.test(
      lower,
    )
  ) {
    return {
      kind: "conflict",
      title: "Account already exists",
      message:
        "An account with this email already exists. Try signing in instead.",
      isSessionError: false,
    };
  }
  if (/password should be at least|weak password|same_password/.test(lower)) {
    return {
      kind: "validation",
      title: "Choose a stronger password",
      message: "Please choose a stronger password with at least 6 characters.",
      isSessionError: false,
    };
  }
  if (/invalid email|unable to validate email/.test(lower)) {
    return {
      kind: "validation",
      title: "Invalid email",
      message: "Please enter a valid email address and try again.",
      isSessionError: false,
    };
  }
  if (/confirmation email|sending email|smtp/.test(lower)) {
    return {
      kind: "unavailable",
      title: "Email unavailable",
      message:
        "We couldn't send the email right now. Please wait a moment and try again.",
      isSessionError: false,
    };
  }

  // Permissions / RLS
  if (
    /permission denied|row-level security|not authorized|forbidden|insufficient privilege/.test(
      lower,
    ) ||
    upperCode === "42501" ||
    status === 403
  ) {
    return {
      kind: "permission",
      title: "Access denied",
      message:
        "You don't have permission to do that. If this looks wrong, please sign out and sign in again or contact support.",
      isSessionError: false,
    };
  }

  // Missing / not found records
  if (
    upperCode === "PGRST116" ||
    status === 404 ||
    /not found|no rows returned|does not exist/.test(lower)
  ) {
    return {
      kind: "not_found",
      title: "Not found",
      message:
        "We couldn't find what you were looking for. It may have been moved or removed.",
      isSessionError: false,
    };
  }

  // Duplicate / unique constraint
  if (
    upperCode === "23505" ||
    /duplicate key|already exists|unique constraint/.test(lower)
  ) {
    return {
      kind: "conflict",
      title: "Already exists",
      message:
        "This item already exists. Please check your details and try again.",
      isSessionError: false,
    };
  }

  // Foreign key constraint
  if (
    upperCode === "23503" ||
    /foreign key constraint|still referenced/.test(lower)
  ) {
    return {
      kind: "conflict",
      title: "Item is in use",
      message:
        "This item is linked to other records and can't be changed right now.",
      isSessionError: false,
    };
  }

  // Input / validation constraints
  if (
    upperCode === "22P02" ||
    upperCode === "23514" ||
    upperCode === "23502" ||
    /invalid input syntax|violates check constraint|null value in column/.test(
      lower,
    )
  ) {
    return {
      kind: "validation",
      title: "Check your details",
      message:
        "Some of the details look incomplete or invalid. Please review and try again.",
      isSessionError: false,
    };
  }

  // File / upload issues
  if (
    /file too large|payload too large|unsupported.*format|upload failed|invalid image|cloudinary/.test(
      lower,
    ) ||
    status === 413
  ) {
    return {
      kind: "upload",
      title: "Upload problem",
      message:
        "We couldn't upload that file. Please try a smaller file or a different format.",
      isSessionError: false,
    };
  }

  // Service unavailable / unconfigured
  if (
    /not configured|service unavailable|bad gateway|maintenance/.test(lower) ||
    status === 502 ||
    status === 503
  ) {
    return {
      kind: "unavailable",
      title: "Temporarily unavailable",
      message: "This service isn't available right now. Please try again shortly.",
      isSessionError: false,
    };
  }

  // Server errors
  if (status !== null && status >= 500) {
    return {
      kind: "unknown",
      title: "Something went wrong",
      message: fallback,
      isSessionError: false,
    };
  }

  // Only allow clean, non-technical, short plain-English messages through
  if (message && !isTechnicalMessage(message)) {
    return {
      kind: "unknown",
      title: "Something went wrong",
      message,
      isSessionError: false,
    };
  }

  return {
    kind: "unknown",
    title: "Something went wrong",
    message: fallback,
    isSessionError: false,
  };
}

export function getFriendlyErrorMessage(
  error: unknown,
  fallback: string = DEFAULT_FALLBACK,
  context?: string,
): string {
  return getAppErrorDetails(error, fallback, context).message;
}
