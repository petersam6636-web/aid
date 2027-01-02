export const APPROVAL_NOTIFICATION_DESTINATION = "/queue";

const MAX_PUSH_BODY_LENGTH = 140;

export function isSafeRelativeDestination(value: string | undefined): value is string {
  if (!value) return false;
  return (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\")
  );
}

export type ServiceApprovalPushContent = {
  title: string;
  body: string;
  destination: string;
  tag: string;
  messageId: string;
};

export function buildServiceApprovalPushContent({
  businessName,
  serviceName,
  queueId,
  queueCode,
  requestId,
}: {
  businessName?: string | null;
  serviceName?: string | null;
  queueId: string;
  queueCode?: string | null;
  requestId: string;
}): ServiceApprovalPushContent {
  const safeBusiness = businessName?.trim() || "Buzaid business";
  const trimmedService = serviceName?.trim();
  const servicePhrase = trimmedService ? `your ${trimmedService} service` : "your service";
  const safeCode = queueCode?.trim();

  const codePart = safeCode ? ` (code: ${safeCode})` : "";
  const fullBody = `Please confirm ${servicePhrase}${codePart} to complete your queue.`;
  const body =
    fullBody.length > MAX_PUSH_BODY_LENGTH
      ? `${fullBody.slice(0, MAX_PUSH_BODY_LENGTH - 3)}...`
      : fullBody;

  return {
    title: `${safeBusiness} · Confirm service`,
    body,
    destination: APPROVAL_NOTIFICATION_DESTINATION,
    tag: `buzaid-approval-${queueId}`,
    messageId: `approval-${requestId}`,
  };
}
