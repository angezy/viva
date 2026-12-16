"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Alert, Badge, Box, Button, Divider, Drawer, IconButton, Skeleton, Stack, Tooltip, Typography } from "@mui/material";
import NotificationsNoneOutlined from "@mui/icons-material/NotificationsNoneOutlined";
import Close from "@mui/icons-material/Close";
import DashboardPushSettings from "./DashboardPushSettings";

const API = "/api/dashboard/notifications";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function NotificationsSection() {
  const drawerId = useId();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(null);
  const [latest, setLatest] = useState(null);
  const [earlier, setEarlier] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const request = useRef(null);
  const unread = latest?.unreadCount ?? 0;
  const page = cursor === null ? latest : earlier;

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const getPage = async (before) => {
      const query = before === null ? "?summary=1" : `?summary=1&before=${before}`;
      const response = await fetch(API + query, { signal: controller.signal });
      if (!response.ok) throw new Error("Unable to load notifications.");
      return response.json();
    };
    try {
      const [first, previous] = await Promise.all([getPage(null), cursor === null ? null : getPage(cursor)]);
      if (controller.signal.aborted) return;
      setLatest(first);
      setEarlier(previous);
      setLoadError("");
    } catch {
      if (!controller.signal.aborted) setLoadError("Unable to load notifications.");
    }
  }, [cursor]);

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (!document.hidden) void refresh();
    };
    const onWorkerMessage = ({ data }) => {
      if (data?.type === "dashboard-notification-open") {
        setCursor(null);
        setOpen(true);
        void refresh();
      }
      if (data?.type === "dashboard-notification-received") refreshWhenVisible();
    };
    const openFromHash = () => {
      if (window.location.hash !== "#notifications") return;
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      setCursor(null);
      setOpen(true);
    };
    const frame = window.requestAnimationFrame(() => {
      openFromHash();
      void refresh();
    });
    const interval = window.setInterval(refreshWhenVisible, 30_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("hashchange", openFromHash);
    navigator.serviceWorker?.addEventListener("message", onWorkerMessage);
    return () => {
      request.current?.abort();
      window.cancelAnimationFrame(frame);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("hashchange", openFromHash);
      navigator.serviceWorker?.removeEventListener("message", onWorkerMessage);
    };
  }, [refresh]);

  const close = () => {
    setOpen(false);
    setCursor(null);
    setActionError("");
  };

  async function update(path, body) {
    setBusy(true);
    setActionError("");
    try {
      const response = await fetch(API + path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("Unable to update notifications.");
      await refresh();
    } catch {
      setActionError("Unable to update notifications. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Tooltip title="Notifications">
        <IconButton
          type="button"
          aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-controls={open ? drawerId : undefined}
          onClick={() => {
            if (open) return close();
            setOpen(true);
            void refresh();
          }}
          sx={{ color: "inherit" }}
        >
          <Badge badgeContent={unread} color="error" max={99}>
            <NotificationsNoneOutlined />
          </Badge>
        </IconButton>
      </Tooltip>
      <Drawer
        anchor="right"
        open={open}
        onClose={close}
        slotProps={{ paper: { id: drawerId, "aria-labelledby": `${drawerId}-title`, sx: { width: "min(100%, 440px)" } } }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 2.5, py: 2 }}>
          <Box>
            <Typography variant="h6" component="h2" id={`${drawerId}-title`} fontWeight={700}>Notifications</Typography>
            {latest && <Typography variant="body2" color="text.secondary" aria-live="polite">{unread ? `${unread} unread` : "No unread notifications"}</Typography>}
          </Box>
          <IconButton aria-label="Close notifications" onClick={close}><Close /></IconButton>
        </Stack>
        <Divider />
        <DashboardPushSettings />
        <Divider />
        <Stack direction="row" sx={{ px: 2, py: 1, justifyContent: "space-between" }}>
          <Button size="small" onClick={() => void refresh()}>Refresh</Button>
          <Button size="small" disabled={!unread || !latest?.notifications[0] || busy} onClick={() => update("", { throughId: latest.notifications[0].id })}>
            Mark all as read
          </Button>
        </Stack>
        <Divider />
        <Box sx={{ flex: 1, overflowY: "auto", minHeight: 0 }} aria-busy={busy || (!page && !loadError)}>
          {loadError && <Alert severity="error" sx={{ m: 2 }}>{loadError}</Alert>}
          {actionError && <Alert severity="error" sx={{ m: 2 }}>{actionError}</Alert>}
          {!page && !loadError && (
            <Stack sx={{ px: 2.5, py: 2 }} spacing={1.5} role="status" aria-label="Loading notifications">
              <Skeleton variant="rounded" height={74} />
              <Skeleton variant="rounded" height={74} />
            </Stack>
          )}
          {page?.notifications.length === 0 && !loadError && (
            <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, py: 4 }}>
              {cursor === null ? "No notifications yet." : "No earlier notifications."}
            </Typography>
          )}
          <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
            {page?.notifications.map((note) => (
              <Box component="li" key={note.id} sx={{ px: 2.5, py: 2, borderBottom: 1, borderColor: "divider", overflowWrap: "anywhere", bgcolor: note.isRead ? "background.paper" : "action.hover" }}>
                <Typography component="h3" variant="subtitle2" fontWeight={note.isRead ? 500 : 700}>
                  {note.title || "Notification"}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "pre-line", mt: 0.5 }}>{note.message}</Typography>
                {note.createdAt && (
                  <Typography component="time" dateTime={note.createdAt} variant="caption" color="text.secondary">
                    {dateFormat.format(new Date(note.createdAt))}
                  </Typography>
                )}
                <Stack direction="row" sx={{ mt: 0.5, flexWrap: "wrap", gap: 0.5 }}>
                  {/^\/dashboard\/[\w/-]+$/.test(note.path || "") && (
                    <Button size="small" component={Link} href={note.path} onClick={close}>View details</Button>
                  )}
                  {!note.isRead && <Button size="small" disabled={busy} onClick={() => update(`/${note.id}`, { isRead: true })}>Mark read</Button>}
                  <Button size="small" color="inherit" disabled={busy} onClick={() => update(`/${note.id}`, { isVisible: false })}>Dismiss</Button>
                </Stack>
              </Box>
            ))}
          </Box>
        </Box>
        {(page?.nextCursor || cursor !== null) && (
          <>
            <Divider />
            <Stack direction="row" sx={{ px: 2, py: 1, justifyContent: "space-between" }}>
              <Button size="small" disabled={cursor === null || busy} onClick={() => setCursor(null)}>Newest</Button>
              <Button size="small" disabled={!page?.nextCursor || busy} onClick={() => { setEarlier(null); setCursor(page.nextCursor); }}>Older</Button>
            </Stack>
          </>
        )}
      </Drawer>
    </>
  );
}
