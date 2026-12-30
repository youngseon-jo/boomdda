// 붐따 web push only: no offline cache.
self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  const badge = typeof data.badge === "number" && self.navigator.setAppBadge
    ? self.navigator.setAppBadge(data.badge).catch(() => {}) : Promise.resolve();
  event.waitUntil(Promise.all([
    badge,
    self.registration.showNotification(data.title || "붐따", {
      body: data.body || "",
      icon: "/icon/192",
      data: { url: data.url || "/" },
    }),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.location.origin));
      if (!open) return self.clients.openWindow(url);
      return open.focus().then((c) => c.navigate(url));
    }),
  );
});
