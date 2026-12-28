import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRegisterRedirectUrl,
  createOneTapNonce,
  isAuthRoute,
  isProtectedAppRoute,
  sanitizeNextPath,
  shouldShowOneTapOnPath,
} from "./session-recovery";

test("classifies auth, protected, and One Tap routes accurately", () => {
  assert.equal(isAuthRoute("/register"), true);
  assert.equal(isAuthRoute("/auth/callback"), true);
  assert.equal(isAuthRoute("/forget"), true);
  assert.equal(isAuthRoute("/home"), false);
  assert.equal(isAuthRoute("/user/queue"), false);

  assert.equal(isProtectedAppRoute("/user"), true);
  assert.equal(isProtectedAppRoute("/user/settings"), true);
  assert.equal(isProtectedAppRoute("/settings"), true);
  assert.equal(isProtectedAppRoute("/queue"), true);
  assert.equal(isProtectedAppRoute("/profile"), true);
  assert.equal(isProtectedAppRoute("/home"), false);

  assert.equal(shouldShowOneTapOnPath("/home"), true);
  assert.equal(shouldShowOneTapOnPath("/register"), true);
  assert.equal(shouldShowOneTapOnPath("/qrcode/abc"), false);
  assert.equal(shouldShowOneTapOnPath("/share-queue/abc"), false);
  assert.equal(shouldShowOneTapOnPath("/auth/callback"), false);
});

test("sanitizes next paths to prevent open redirects and loops", () => {
  assert.equal(sanitizeNextPath("/user/queue"), "/user/queue");
  assert.equal(sanitizeNextPath("/queue?tab=active"), "/queue?tab=active");
  assert.equal(sanitizeNextPath("https://evil.example"), null);
  assert.equal(sanitizeNextPath("//evil.example"), null);
  assert.equal(sanitizeNextPath("/\\evil.example"), null);
  assert.equal(sanitizeNextPath("/register"), null);
  assert.equal(sanitizeNextPath("/auth/callback"), null);
  assert.equal(sanitizeNextPath("/home\nLocation: evil"), null);
});

test("builds safe register redirect URLs with reason and next", () => {
  assert.equal(
    buildRegisterRedirectUrl({
      reason: "session_expired",
      nextPath: "/user/settings",
    }),
    "/register?reason=session_expired&next=%2Fuser%2Fsettings",
  );
  assert.equal(
    buildRegisterRedirectUrl({
      reason: "session_expired",
      nextPath: "https://evil.example",
    }),
    "/register?reason=session_expired",
  );
  assert.equal(buildRegisterRedirectUrl({ nextPath: "/register" }), "/register");
});

test("generates distinct raw and SHA-256 hashed nonces for Google One Tap", async () => {
  const first = await createOneTapNonce();
  const second = await createOneTapNonce();
  assert.match(first.rawNonce, /^[a-f0-9]{64}$/);
  assert.match(first.hashedNonce, /^[a-f0-9]{64}$/);
  assert.notEqual(first.rawNonce, first.hashedNonce);
  assert.notEqual(first.rawNonce, second.rawNonce);
});
