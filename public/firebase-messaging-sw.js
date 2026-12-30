/* global firebase */

importScripts(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js",
);
importScripts(
  "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js",
);

const swParams = new URL(self.location.href).searchParams;
const firebaseConfig = {
  apiKey: swParams.get("apiKey") || "",
  authDomain: swParams.get("authDomain") || "",
  projectId: swParams.get("projectId") || "",
  storageBucket: swParams.get("storageBucket") || "",
  messagingSenderId: swParams.get("messagingSenderId") || "",
  appId: swParams.get("appId") || "",
};

if (firebaseConfig.apiKey && firebaseConfig.projectId) {
  firebase.initializeApp(firebaseConfig);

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
}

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

const PWA_CACHE_NAME = "buzaid-pwa-v1";
const PWA_PRECACHE_URLS = [
  "/offline.html",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/pwa-maskable-512x512.png",
  "/apple-touch-icon.png",
  "/logo.png",
  "/buzaid-hero-banner.jpg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PWA_CACHE_NAME)
      .then((cache) => cache.addAll(PWA_PRECACHE_URLS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("buzaid-pwa-") && key !== PWA_CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/auth/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match("/offline.html");
        return cached || Response.error();
      }),
    );
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith("/pwa-") ||
    url.pathname === "/apple-touch-icon.png" ||
    url.pathname === "/logo.png" ||
    url.pathname === "/buzaid-hero-banner.jpg" ||
    url.pathname === "/offline.html";

  if (isStaticAsset) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              void caches.open(PWA_CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});
