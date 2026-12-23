// Only here for notifications. Nothing is cached: lists should never be stale,
// and shouldn't linger on a shared device.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  const n = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(n.title || "Family Wishlist", {
    body: n.body || "Something changed.",
    icon: "/icon-192.png",
    badge: "/badge.png",
    tag: n.url || "/",
    renotify: true,
    data: { url: n.url || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.origin).href;
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window" });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    return open.navigate(url);
  })());
});
