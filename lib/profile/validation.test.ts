import test from "node:test";
import assert from "node:assert/strict";
import {
  getProfileInitials,
  getSafeProfileImageUrl,
  resolveProfileSnapshot,
  validateProfileInput,
  validateProfilePhotoFile,
  validateRequiredQueuePhone,
} from "./validation";

test("validateProfileInput trims valid name and phone number", () => {
  const result = validateProfileInput({
    displayName: "  Ama Mensah  ",
    phoneNumber: "  +233 24 123 4567  ",
  });
  assert.deepEqual(result, {
    ok: true,
    value: {
      user_name: "Ama Mensah",
      phone_number: "+233 24 123 4567",
    },
  });
});

test("validateProfileInput allows blank phone number as null", () => {
  const result = validateProfileInput({
    displayName: "Kofi",
    phoneNumber: "   ",
  });
  assert.deepEqual(result, {
    ok: true,
    value: { user_name: "Kofi", phone_number: null },
  });
});

test("validateProfileInput rejects empty display name", () => {
  const result = validateProfileInput({
    displayName: "   ",
    phoneNumber: "0241234567",
  });
  assert.equal(result.ok, false);
});

test("validateProfileInput rejects malformed or too-short phone numbers", () => {
  assert.equal(
    validateProfileInput({ displayName: "Kofi", phoneNumber: "123" }).ok,
    false,
  );
  assert.equal(
    validateProfileInput({ displayName: "Kofi", phoneNumber: "abc-def-ghij" }).ok,
    false,
  );
});

test("getSafeProfileImageUrl allows https and root-relative paths only", () => {
  assert.equal(
    getSafeProfileImageUrl("https://res.cloudinary.com/demo/image/upload/a.jpg"),
    "https://res.cloudinary.com/demo/image/upload/a.jpg",
  );
  assert.equal(getSafeProfileImageUrl("/avatars/male.svg"), "/avatars/male.svg");
  assert.equal(getSafeProfileImageUrl("//evil.example/a.png"), null);
  assert.equal(getSafeProfileImageUrl("javascript:alert(1)"), null);
  assert.equal(getSafeProfileImageUrl("data:image/png;base64,abc"), null);
  assert.equal(getSafeProfileImageUrl("http://example.com/a.jpg"), null);
});

test("validateProfilePhotoFile enforces allowed types and max 5 MB", () => {
  assert.deepEqual(
    validateProfilePhotoFile({ type: "image/jpeg", size: 1024 }),
    { ok: true },
  );
  assert.equal(
    validateProfilePhotoFile({ type: "image/svg+xml", size: 1024 }).ok,
    false,
  );
  assert.equal(
    validateProfilePhotoFile({ type: "image/png", size: 6 * 1024 * 1024 }).ok,
    false,
  );
  assert.equal(
    validateProfilePhotoFile({ type: "image/webp", size: 0 }).ok,
    false,
  );
});

test("getProfileInitials returns up to two uppercase initials", () => {
  assert.equal(getProfileInitials("Ama Osei Boateng"), "AO");
  assert.equal(getProfileInitials("Kojo"), "K");
  assert.equal(getProfileInitials("   "), "");
});

test("validateRequiredQueuePhone requires a valid phone number", () => {
  assert.deepEqual(validateRequiredQueuePhone("  +233 24  123 4567 "), {
    ok: true,
    value: "+233 24 123 4567",
  });
  assert.equal(validateRequiredQueuePhone("   ").ok, false);
  assert.equal(validateRequiredQueuePhone("12345").ok, false);
  assert.equal(validateRequiredQueuePhone("call-me-now").ok, false);
});

test("resolveProfileSnapshot prefers roles values over OAuth metadata", () => {
  assert.deepEqual(
    resolveProfileSnapshot({
      roleRow: {
        user_name: "Ama DB",
        phone_number: "+233 24 111 2222",
        photo: "https://res.cloudinary.com/demo/image/upload/ama-db.jpg",
      },
      metadata: {
        full_name: "Ama Google",
        phone_number: "+233 20 000 0000",
        avatar_url: "https://lh3.googleusercontent.com/ama-google.jpg",
      },
    }),
    {
      displayName: "Ama DB",
      phoneNumber: "+233 24 111 2222",
      photoUrl: "https://res.cloudinary.com/demo/image/upload/ama-db.jpg",
    },
  );

  assert.deepEqual(
    resolveProfileSnapshot({
      roleRow: { user_name: null, phone_number: "", photo: null },
      metadata: {
        name: "Kojo Google",
        picture: "https://lh3.googleusercontent.com/kojo.jpg",
      },
    }),
    {
      displayName: "Kojo Google",
      phoneNumber: "",
      photoUrl: "https://lh3.googleusercontent.com/kojo.jpg",
    },
  );
});
