import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../public/dashboard/notification-worker.js", import.meta.url), "utf8");

function setupWorker(windows = []) {
  const listeners = {};
  const notifications = [];
  const opened = [];
  runInNewContext(source, {
    URL,
    self: {
      addEventListener: (type, listener) => { listeners[type] = listener; },
      registration: { showNotification: async (title, options) => { notifications.push({ title, ...options }); } },
      clients: {
        matchAll: async () => windows,
        openWindow: async (url) => { opened.push(url); },
      },
    },
  });
  return { listeners, notifications, opened };
}

test("push presents a generic alert and refreshes the dashboard", async () => {
  const messages = [];
  const worker = setupWorker([
    { url: "https://example.com/dashboard/Overview", postMessage: ({ type }) => messages.push(type) },
    { url: "https://example.com/shop", postMessage: () => assert.fail("The storefront should not receive dashboard messages") },
  ]);
  let wait;
  worker.listeners.push({
    data: { json: () => ({ id: 7, title: "Private data", path: "https://example.net" }) },
    waitUntil: (promise) => { wait = promise; },
  });
  await wait;
  assert.equal(worker.notifications[0].title, "Dashboard update");
  assert.equal(worker.notifications[0].tag, "dashboard-notification-7");
  assert.equal(worker.notifications[0].data.id, 7);
  assert.deepEqual(Object.keys(worker.notifications[0].data), ["id"]);
  assert.deepEqual(messages, ["dashboard-notification-received"]);
});

test("tapping a push opens the exact alert in an existing dashboard or a new tab", async () => {
  const messages = [];
  const focus = async () => { messages.push("focus"); };
  const worker = setupWorker([{
    url: "https://example.com/dashboard/orders",
    navigate: async (url) => {
      messages.push(url);
      return { focus };
    },
  }]);
  const closed = setupWorker();
  for (const { listeners } of [worker, closed]) {
    let wait;
    listeners.notificationclick({
      notification: { close: () => {}, data: { id: 7 } },
      waitUntil: (promise) => { wait = promise; },
    });
    await wait;
  }
  assert.deepEqual(messages, ["/dashboard/notifications?notification=7", "focus"]);
  assert.deepEqual(worker.opened, []);
  assert.deepEqual(closed.opened, ["/dashboard/notifications?notification=7"]);
});

test("legacy push alerts and malformed IDs open the notification center", async () => {
  const { listeners, opened } = setupWorker();
  for (const data of [undefined, { id: "https://example.net" }]) {
    let wait;
    listeners.notificationclick({
      notification: { close: () => {}, data },
      waitUntil: (promise) => { wait = promise; },
    });
    await wait;
  }
  assert.deepEqual(opened, ["/dashboard/notifications", "/dashboard/notifications"]);
});
