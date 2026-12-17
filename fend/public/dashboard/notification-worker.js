self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));

self.addEventListener("push", (event) => {
  let payload;
  try { payload = event.data?.json(); } catch { /* Show a generic alert for an empty payload. */ }
  const receivedId = payload?.id;
  const id = Number.isInteger(receivedId) && receivedId > 0 && receivedId <= 2147483647 ? receivedId : null;
  const isTest = payload?.test === true;
  const critical = payload?.critical === true;
  event.waitUntil(Promise.all([
    self.registration.showNotification(isTest ? "Dashboard test notification" : critical ? "Important dashboard update" : "Dashboard update", {
      body: isTest ? "Browser push is working on this device." : "Open notifications to see what happened.",
      icon: "/Weluxo.png",
      badge: "/Weluxo.png",
      tag: isTest ? "dashboard-test" : id ? `dashboard-notification-${id}` : "dashboard-notification",
      data: { id },
    }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if (new URL(client.url).pathname.startsWith("/dashboard/")) {
          client.postMessage({ type: "dashboard-notification-received" });
        }
      }
    }),
  ]));
});

self.addEventListener("pushsubscriptionchange", (event) => {
  if (!event.oldSubscription || !event.newSubscription) return;
  event.waitUntil(fetch("/api/dashboard/notifications/push/renew", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      previousEndpoint: event.oldSubscription.endpoint,
      subscription: event.newSubscription.toJSON(),
    }),
  }).catch(() => {}));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const id = event.notification.data?.id;
    const center = "/dashboard/notifications";
    const target = Number.isInteger(id) && id > 0 && id <= 2147483647 ? `${center}?notification=${id}` : center;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const dashboard = windows.find((client) => new URL(client.url).pathname.startsWith("/dashboard/"));
    if (dashboard) {
      try {
        const url = new URL(dashboard.url);
        const destination = url.pathname + url.search === target ? dashboard : await dashboard.navigate(target);
        if (destination) {
          await destination.focus();
          return;
        }
      } catch { /* The dashboard tab may have closed during navigation. */ }
    }
    await self.clients.openWindow(target);
  })());
});
