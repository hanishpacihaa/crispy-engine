/* Coffee Make Cozy — shows order alerts on the customer's phone. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || "Coffee Make Cozy", {
    body: d.body || "Your order has been updated.",
    icon: "assets/img/icon-192.png",
    badge: "assets/img/badge-96.png",
    tag: d.tag || "cmc-order",
    renotify: true,
    data: { url: d.url || "track.html" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url || "track.html";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
    for (const w of wins) if (w.url.includes("track.html") && "focus" in w) { w.navigate(url); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
