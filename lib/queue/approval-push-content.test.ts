import assert from "node:assert/strict";
import test from "node:test";
import {
  APPROVAL_NOTIFICATION_DESTINATION,
  buildServiceApprovalPushContent,
  isSafeRelativeDestination,
} from "./approval-push-content";

test("buildServiceApprovalPushContent includes business, service, code, and /queue destination", () => {
  const content = buildServiceApprovalPushContent({
    businessName: "Crown & Fade Studio",
    serviceName: "Precision Haircut",
    queueId: "queue-123",
    queueCode: "482910",
    requestId: "req-456",
  });

  assert.equal(content.title, "Crown & Fade Studio · Confirm service");
  assert.equal(
    content.body,
    "Please confirm your Precision Haircut service (code: 482910) to complete your queue.",
  );
  assert.equal(content.destination, APPROVAL_NOTIFICATION_DESTINATION);
  assert.equal(content.tag, "buzaid-approval-queue-123");
  assert.equal(content.messageId, "approval-req-456");
});

test("buildServiceApprovalPushContent falls back cleanly when names or code are missing", () => {
  const content = buildServiceApprovalPushContent({
    businessName: "   ",
    serviceName: null,
    queueId: "q-1",
    queueCode: "",
    requestId: "r-1",
  });

  assert.equal(content.title, "Buzaid business · Confirm service");
  assert.equal(
    content.body,
    "Please confirm your service to complete your queue.",
  );
});

test("buildServiceApprovalPushContent truncates very long service names cleanly", () => {
  const longService = "A".repeat(200);
  const content = buildServiceApprovalPushContent({
    businessName: "Clinic",
    serviceName: longService,
    queueId: "q-2",
    queueCode: "111222",
    requestId: "r-2",
  });

  assert.equal(content.body.length, 140);
  assert.ok(content.body.endsWith("..."));
});

test("isSafeRelativeDestination allows only safe same-origin relative paths", () => {
  assert.equal(isSafeRelativeDestination("/queue"), true);
  assert.equal(isSafeRelativeDestination("/indox?conversationId=123"), true);
  assert.equal(isSafeRelativeDestination(undefined), false);
  assert.equal(isSafeRelativeDestination(""), false);
  assert.equal(isSafeRelativeDestination("https://evil.example/queue"), false);
  assert.equal(isSafeRelativeDestination("//evil.example/queue"), false);
  assert.equal(isSafeRelativeDestination("/\\evil.example"), false);
});
