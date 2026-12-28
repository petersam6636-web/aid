import test from "node:test";
import assert from "node:assert/strict";
import {
  getAppErrorDetails,
  getFriendlyErrorMessage,
  isSessionError,
  isSessionExpiredMessage,
} from "./errors";

test("detects missing or expired JWT errors and marks them as session errors", () => {
  const cases = [
    { message: "JWT expired", code: "PGRST301" },
    { message: "No suitable key or wrong key type", code: "PGRST302" },
    new Error("Auth session missing!"),
    { name: "AuthSessionMissingError", message: "Auth session missing" },
    { message: "Request failed", status: 401 },
    { message: "Missing authorization header" },
    { message: "invalid_grant: token has expired" },
    { message: "bad_jwt" },
  ];

  for (const error of cases) {
    assert.equal(isSessionError(error), true);
    const details = getAppErrorDetails(error);
    assert.equal(details.kind, "session");
    assert.equal(details.isSessionError, true);
    assert.equal(details.title, "Session expired");
    assert.match(details.message, /sign out and log in again/i);
    assert.equal(isSessionExpiredMessage(details.message), true);
    assert.doesNotMatch(details.message, /jwt|pgrst|authsession/i);
  }
});

test("maps network, timeout, rate limit, permission, not-found, conflict, validation, and upload errors cleanly", () => {
  assert.equal(getAppErrorDetails(new TypeError("Failed to fetch")).kind, "network");
  assert.equal(getAppErrorDetails({ message: "AbortError", status: 408 }).kind, "timeout");
  assert.equal(getAppErrorDetails({ message: "Too many requests", status: 429 }).kind, "rate_limit");

  const perm = getAppErrorDetails({
    code: "42501",
    message: 'permission denied for table "service_queues"',
  });
  assert.equal(perm.kind, "permission");
  assert.doesNotMatch(perm.message, /service_queues|42501/);

  const notFound = getAppErrorDetails({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" });
  assert.equal(notFound.kind, "not_found");
  assert.doesNotMatch(notFound.message, /PGRST116/);

  const dup = getAppErrorDetails({ code: "23505", message: "duplicate key value violates unique constraint" });
  assert.equal(dup.kind, "conflict");

  const validation = getAppErrorDetails({ code: "22P02", message: 'invalid input syntax for type uuid: "abc"' });
  assert.equal(validation.kind, "validation");
  assert.doesNotMatch(validation.message, /uuid|22P02/);

  const upload = getAppErrorDetails({ status: 413, message: "Payload too large" });
  assert.equal(upload.kind, "upload");
});

test("never leaks raw stack traces, TypeErrors, or SQL internals", () => {
  const raw = new Error("Cannot read properties of undefined (reading 'user_id')\n    at load (/app/foo.ts:10:4)");
  const message = getFriendlyErrorMessage(raw, "Unable to load your queue.");
  assert.equal(message, "Unable to load your queue.");
});

test("preserves short plain-English messages meant for users", () => {
  assert.equal(
    getFriendlyErrorMessage("Enter a valid 6-digit PIN to continue."),
    "Enter a valid 6-digit PIN to continue.",
  );
});
