/* global firebase */

importScripts(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js",
);
importScripts(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js",
);

firebase.initializeApp({
  apiKey: "AIzaSyDe4gidn8hSzVhBlVykhvIx6nQS_5rHL94",
  authDomain: "buzad-6a8ac.firebaseapp.com",
  projectId: "buzad-6a8ac",
  storageBucket: "buzad-6a8ac.firebasestorage.app",
  messagingSenderId: "152629517026",
  appId: "1:152629517026:web:97f7ded085e808be741cbb",
  measurementId: "G-1150PQZMS9",
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  // When FCM sends a `notification` payload, the browser already displays it
  // automatically in the background. Only call showNotification manually for
  // data-only messages so users never receive duplicate notifications.
  if (payload.notification) return;

  const data = payload.data || {};
  const title = data.title || "New message on Buzaid";
  const body = data.body || "You received a new message.";
  const conversationId = data.conversation_id || "";
  const destination =
    data.destination ||
    (conversationId && conversationId !== "announcement"
      ? `/indox?conversationId=${encodeURIComponent(conversationId)}`
      : "/indox");
  const tag =
    data.tag ||
    (conversationId ? `buzaid-chat-${conversationId}` : "buzaid-message");

  return self.registration.showNotification(title, {
    body,
    icon: "/logo.png",
    badge: "/logo.png",
    tag,
    renotify: true,
    data: {
      conversationId,
      destination,
    },
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const notificationData =
    event.notification.data?.FCM_MSG?.data ||
    event.notification.data ||
    {};
  const conversationId = notificationData.conversationId || notificationData.conversation_id;
  const rawDestination =
    notificationData.destination ||
    (conversationId && conversationId !== "announcement"
      ? `/indox?conversationId=${encodeURIComponent(conversationId)}`
      : "/indox");
  const targetUrl = new URL(rawDestination, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin)) {
            try {
              const navigated = await client.navigate(targetUrl);
              return (navigated || client).focus();
            } catch {
              return client.focus();
            }
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
