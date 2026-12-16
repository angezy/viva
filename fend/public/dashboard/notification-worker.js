self.addEventListener("push", (event) => {
  let id;
  try { id = event.data?.json()?.id; } catch { /* Show the dashboard alert for an empty payload. */ }
  event.waitUntil(Promise.all([
    self.registration.showNotification("Dashboard update", {
      body: "Open notifications to see what happened.",
      icon: "/Weluxo.png",
      tag: id ? `dashboard-notification-${id}` : "dashboard-notification",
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

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const dashboard = windows.find((client) => new URL(client.url).pathname.startsWith("/dashboard/"));
    if (dashboard) {
      await dashboard.focus();
      dashboard.postMessage({ type: "dashboard-notification-open" });
    } else {
      await self.clients.openWindow("/dashboard/Overview#notifications");
    }
  })());
});
