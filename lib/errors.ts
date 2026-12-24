const DEFAULT_FALLBACK =
  "Something went wrong on our side. Please try again in a moment.";

const TECHNICAL_PATTERNS = [
  /\b(PGRST\d+|SQLSTATE|postgres(?:ql)?|supabase|cloudinary|firebase|firestore|vercel|turbopack|next\.js|nextjs|prisma|drizzle)\b/i,
  /\b(syntax error|relation ".+" does not exist|column ".+" does not exist|violates .+ constraint|duplicate key value|row-level security|permission denied for (?:table|schema|function|sequence|relation)|invalid input syntax|null value in column)\b/i,
  /\b(jwt|jws|bearer token|service[_ ]role|secret[_ ]key|api[_ ]key|env(?:ironment)? variable|next_public_|smtp|dashboard\s*>|stack trace|at\s+\w+\s+\(|internal server error|bad gateway|gateway timeout)\b/i,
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
      message: (error.message || "").trim(),
      code:
        typeof withMeta.code === "string" || typeof withMeta.code === "number"
          ? String(withMeta.code)
          : "",
      status: typeof withMeta.status === "number" ? withMeta.status : null,
    };
  }

  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    const message =
      typeof record.message === "string"
        ? record.message.trim()
        : typeof record.error_description === "string"
          ? record.error_description.trim()
          : typeof record.error === "string"
            ? record.error.trim()
            : "";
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
    return { message, code, status };
  }

  return { message: "", code: "", status: null };
}

function isTechnicalMessage(message: string): boolean {
  if (!message) return true;
  if (message.length > 200) return true;
  if (message.includes("\n")) return true;
  return TECHNICAL_PATTERNS.some((pattern) => pattern.test(message));
}

export function getFriendlyErrorMessage(
  error: unknown,
  fallback: string = DEFAULT_FALLBACK,
  context?: string,
): string {
  if (context && error) {
    console.error(`[${context}]`, error);
  }

  const { message, code, status } = extractRawError(error);
  const lower = message.toLowerCase();
  const upperCode = code.toUpperCase();

  // Offline / connection errors
  if (
    /failed to fetch|networkerror|load failed|network request failed|econnrefused|enotfound|eai_again|err_network|offline/.test(
      lower,
    ) ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  ) {
    return "We couldn't connect right now. Please check your internet connection and try again.";
  }

  // Timeout / aborted requests
  if (
    /timeout|timed out|etimedout|aborterror|the operation was aborted/.test(
      lower,
    ) ||
    status === 408 ||
    status === 504
  ) {
    return "That took a little too long. Please try again in a moment.";
  }

  // Rate limiting
  if (
    /rate limit|over_email_send_rate_limit|too many requests|too many attempts/.test(
      lower,
    ) ||
    status === 429
  ) {
    return "Too many attempts right now. Please wait a minute and try again.";
  }

  // Auth-specific friendly messages
  if (/invalid login credentials|invalid_credentials|wrong password/.test(lower)) {
    return "Your email or password doesn't match. Please double-check and try again.";
  }
  if (/email not confirmed|email_not_confirmed/.test(lower)) {
    return "Please verify your email address first, then try signing in again.";
  }
  if (
    /user already registered|already been registered|email already in use|email_exists/.test(
      lower,
    )
  ) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (/password should be at least|weak password|same_password/.test(lower)) {
    return "Please choose a stronger password with at least 6 characters.";
  }
  if (/invalid email|unable to validate email/.test(lower)) {
    return "Please enter a valid email address and try again.";
  }
  if (/confirmation email|sending email|smtp/.test(lower)) {
    return "We couldn't send the email right now. Please wait a moment and try again.";
  }
  if (
    /jwt|session expired|auth session missing|token expired|invalid_grant|not authenticated|unauthorized|please sign in/.test(
      lower,
    ) ||
    status === 401
  ) {
    return "Your session has expired. Please sign in again to continue.";
  }

  // Permissions / RLS
  if (
    /permission denied|row-level security|not authorized|forbidden|insufficient privilege/.test(
      lower,
    ) ||
    upperCode === "42501" ||
    status === 403
  ) {
    return "You don't have permission to do that. Please contact support if you think this is a mistake.";
  }

  // Missing / not found records
  if (
    upperCode === "PGRST116" ||
    status === 404 ||
    /not found|no rows returned|does not exist/.test(lower)
  ) {
    return "We couldn't find what you were looking for. It may have been moved or removed.";
  }

  // Duplicate / unique constraint
  if (upperCode === "23505" || /duplicate key|already exists|unique constraint/.test(lower)) {
    return "This item already exists. Please check your details and try again.";
  }

  // Foreign key constraint
  if (upperCode === "23503" || /foreign key constraint|still referenced/.test(lower)) {
    return "This item is linked to other records and can't be changed right now.";
  }

  // Input / validation constraints
  if (
    upperCode === "22P02" ||
    upperCode === "23514" ||
    upperCode === "23502" ||
    /invalid input syntax|violates check constraint|null value in column/.test(lower)
  ) {
    return "Some of the details look incomplete or invalid. Please review and try again.";
  }

  // File / upload issues
  if (
    /file too large|payload too large|unsupported.*format|upload failed|invalid image|cloudinary/.test(
      lower,
    ) ||
    status === 413
  ) {
    return "We couldn't upload that file. Please try a smaller file or a different format.";
  }

  // Service unavailable / unconfigured
  if (
    /not configured|service unavailable|bad gateway|maintenance/.test(lower) ||
    status === 502 ||
    status === 503
  ) {
    return "This service isn't available right now. Please try again shortly.";
  }

  // Server errors
  if (status !== null && status >= 500) {
    return fallback;
  }

  // Only allow clean, non-technical, short plain-English messages through
  if (message && !isTechnicalMessage(message)) {
    return message;
  }

  return fallback;
}
