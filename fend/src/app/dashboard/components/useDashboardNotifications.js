"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const API = "/api/dashboard/notifications";
const CHANGE_EVENT = "dashboard-notifications-changed";
export const NOTIFICATION_CENTER = "/dashboard/notifications";
export const NOTIFICATION_SETTINGS = `${NOTIFICATION_CENTER}?settings=1`;

export function notificationCenterHref(id) {
  return Number.isInteger(id) && id > 0 && id <= 2147483647
    ? `${NOTIFICATION_CENTER}?notification=${id}`
    : NOTIFICATION_CENTER;
}

export async function notificationRequest(path, method, body) {
  const response = await fetch(API + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.error || "Unable to update notifications. Try again.");
    error.status = response.status;
    throw error;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return data;
}

export function updateNotification(body, id) {
  return notificationRequest(id ? `/${id}` : "", "PATCH", body);
}

export function useNotificationResource(path, { poll = false } = {}) {
  const [result, setResult] = useState(null);
  const request = useRef(null);

  const refresh = useCallback(async () => {
    if (path === null) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch(API + path, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(response.status === 404 ? "This notification is unavailable." : "Unable to load notifications.");
      }
      const data = await response.json();
      if (!controller.signal.aborted) setResult({ path, data, error: "" });
    } catch (error) {
      if (!controller.signal.aborted) {
        setResult((previous) => ({ path, data: previous?.path === path ? previous.data : null, error: error.message }));
      }
    }
  }, [path]);

  useEffect(() => {
    if (path === null) return;
    const refreshWhenVisible = () => {
      if (!document.hidden) void refresh();
    };
    const onWorkerMessage = ({ data }) => {
      if (data?.type === "dashboard-notification-received" || data?.type === "dashboard-notifications-changed") refreshWhenVisible();
    };
    const initial = window.setTimeout(refresh, 0);
    window.addEventListener(CHANGE_EVENT, refresh);
    const interval = poll ? window.setInterval(refreshWhenVisible, 30_000) : null;
    if (poll) {
      document.addEventListener("visibilitychange", refreshWhenVisible);
      navigator.serviceWorker?.addEventListener("message", onWorkerMessage);
    }
    return () => {
      request.current?.abort();
      window.clearTimeout(initial);
      window.clearInterval(interval);
      window.removeEventListener(CHANGE_EVENT, refresh);
      if (poll) {
        document.removeEventListener("visibilitychange", refreshWhenVisible);
        navigator.serviceWorker?.removeEventListener("message", onWorkerMessage);
      }
    };
  }, [path, poll, refresh]);

  const current = result?.path === path ? result : null;
  return { data: current?.data ?? null, error: current?.error ?? "", refresh };
}
