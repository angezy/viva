"use client";

import { useEffect, useState } from "react";
import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import { notificationRequest } from "./useDashboardNotifications";

const API = "/api/dashboard/notifications/push";
const WORKER = "/dashboard/notification-worker.js";
const SCOPE = "/dashboard/";

function keyBytes(value) {
  return Uint8Array.from(window.atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

async function workerRegistration() {
  const existing = await navigator.serviceWorker.getRegistration(SCOPE);
  if (existing?.scope === new URL(SCOPE, window.location.origin).href) return existing;
  return null;
}

function waitForWorker(registration) {
  return new Promise((resolve, reject) => {
    const worker = registration.installing || registration.waiting || registration.active;
    const timer = window.setTimeout(() => {
      worker?.removeEventListener("statechange", check);
      reject(new Error("Browser push setup timed out. Reopen notifications to try again."));
    }, 8000);
    function check() {
      if (registration.active?.state !== "activated") return;
      window.clearTimeout(timer);
      worker?.removeEventListener("statechange", check);
      resolve(registration);
    }
    worker?.addEventListener("statechange", check);
    check();
  });
}

async function pushStatus(subscription) {
  let url = API;
  if (subscription) {
    const endpoint = new URL(subscription.endpoint).href;
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
    const device = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
    url += `?device=${device}`;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to load browser push settings.");
  return response.json();
}

export default function DashboardPushSettings() {
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");

  useEffect(() => {
    let mounted = true;
    async function load() {
      if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (mounted) setSettings({ unavailable: "Browser push is unavailable on this device." });
        return;
      }
      try {
        let registration = await workerRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        const status = await pushStatus(subscription);
        if (status.publicKey && Notification.permission !== "denied" && !registration?.active) {
          registration = await waitForWorker(await navigator.serviceWorker.register(WORKER, { scope: SCOPE }));
        }
        if (mounted) setSettings({ ...status, registration, subscription, permission: Notification.permission });
      } catch (err) {
        if (mounted) {
          setSettings({ unavailable: "Push settings are unavailable." });
          setError(err.message);
        }
      }
    }
    void load();
    return () => { mounted = false; };
  }, []);

  async function toggle() {
    setBusy(true);
    setError("");
    setConfirmation("");
    try {
      if (settings.subscribed && settings.subscription) {
        await notificationRequest("/push", "DELETE", { endpoint: settings.subscription.endpoint });
        await settings.subscription.unsubscribe().catch(() => false);
        setSettings({ ...settings, subscribed: false, subscription: null, permission: Notification.permission });
        return;
      }

      const manager = settings.registration.pushManager;
      const applicationServerKey = keyBytes(settings.publicKey);
      let subscription = settings.subscription;
      if (subscription && new Uint8Array(subscription.options.applicationServerKey).toString() !== applicationServerKey.toString()) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await manager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const register = () => notificationRequest("/push", "POST", { subscription: subscription.toJSON(), applicationKey: settings.publicKey });
      try {
        try {
          await register();
        } catch (error) {
          if (error.status !== 409 || subscription !== settings.subscription) throw error;
          await subscription.unsubscribe();
          subscription = null;
          subscription = await manager.subscribe({ userVisibleOnly: true, applicationServerKey });
          await register();
        }
      } catch (err) {
        setSettings({ ...settings, subscription, permission: Notification.permission });
        throw err;
      }
      setSettings({ ...settings, subscribed: true, subscription, permission: Notification.permission });
    } catch (err) {
      if (Notification.permission === "denied") {
        setSettings((current) => ({ ...current, permission: "denied" }));
        setError("Allow notifications in your browser site settings to enable push.");
      } else {
        setError(err.message || "Unable to update browser push.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setError("");
    setConfirmation("");
    try {
      await notificationRequest("/push/test", "POST", { endpoint: settings.subscription.endpoint });
      setConfirmation("Test alert queued for this browser.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  let description = "Checking this browser…";
  if (settings) {
    if (settings.unavailable) description = settings.unavailable;
    else if (settings.permission === "denied") description = "Notifications are blocked in browser settings.";
    else if (!settings.publicKey) description = "Browser push needs server configuration.";
    else description = settings.subscribed ? "Enabled on this browser." : "Get alerts when the dashboard is closed.";
  }
  const canToggle = settings?.subscribed || (settings?.publicKey && settings?.registration && settings.permission !== "denied");

  return (
    <Box sx={{ px: 2.5, py: 1.5 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
        <Box>
          <Typography variant="subtitle2" fontWeight={700}>Browser push</Typography>
          <Typography variant="body2" color="text.secondary">{description}</Typography>
        </Box>
        <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
          {settings?.subscribed && settings.subscription && <Button size="small" disabled={busy} onClick={sendTest}>Send test</Button>}
          {canToggle && (
            <Button size="small" variant="outlined" disabled={busy} onClick={toggle}>
              {settings.subscribed ? "Disable" : "Enable"}
            </Button>
          )}
        </Stack>
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
      {confirmation && <Alert severity="success" sx={{ mt: 1 }}>{confirmation}</Alert>}
    </Box>
  );
}
