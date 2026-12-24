type QueueApprovalPayload =
  | { action: "request"; queueId: string }
  | {
      action: "respond";
      requestId: string;
      approve: boolean;
      customerName?: string;
      pin?: string;
      queueCode?: string;
    }
  | {
      action: "manual_serve";
      queueId?: string;
      customerName: string;
      pin: string;
      queueCode: string;
      projectId?: string;
    }
  | {
      action: "qr_serve_notify";
      queueId: string;
      projectId: string;
      customerName: string;
      pin: string;
      queueCode: string;
    }
  | {
      action: "owner_served_notify";
      queueId: string;
    };

export type QueueApprovalResponse = {
  status: string;
  queueId?: string;
  projectId?: string;
  userId?: string;
  queueCode?: string;
  messageSent?: boolean;
  conversationId?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function postQueueServiceApproval(
  payload: QueueApprovalPayload,
): Promise<QueueApprovalResponse> {
  const response = await fetch("/api/queue-service-approval", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const responseBody: unknown = await response.json();

  if (!response.ok) {
    const message =
      isRecord(responseBody) && typeof responseBody.error === "string"
        ? responseBody.error
        : "The queue action could not be completed.";
    throw new Error(message);
  }
  if (!isRecord(responseBody) || typeof responseBody.status !== "string") {
    throw new Error("The queue action returned an invalid response.");
  }

  return {
    status: responseBody.status,
    ...(typeof responseBody.queueId === "string"
      ? { queueId: responseBody.queueId }
      : {}),
    ...(typeof responseBody.projectId === "string"
      ? { projectId: responseBody.projectId }
      : {}),
    ...(typeof responseBody.userId === "string"
      ? { userId: responseBody.userId }
      : {}),
    ...(typeof responseBody.queueCode === "string"
      ? { queueCode: responseBody.queueCode }
      : {}),
    ...(typeof responseBody.messageSent === "boolean"
      ? { messageSent: responseBody.messageSent }
      : {}),
    ...(typeof responseBody.conversationId === "string"
      ? { conversationId: responseBody.conversationId }
      : {}),
  };
}
