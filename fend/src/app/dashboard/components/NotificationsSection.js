"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Alert, Badge, Box, Button, Divider, Drawer, IconButton, List, ListItemButton, Skeleton, Stack, Tooltip, Typography } from "@mui/material";
import ArrowForward from "@mui/icons-material/ArrowForward";
import DraftsOutlined from "@mui/icons-material/DraftsOutlined";
import NotificationsNoneOutlined from "@mui/icons-material/NotificationsNoneOutlined";
import Close from "@mui/icons-material/Close";
import SettingsOutlined from "@mui/icons-material/SettingsOutlined";
import { NOTIFICATION_CENTER, NOTIFICATION_SETTINGS, notificationCenterHref, updateNotification, useNotificationResource } from "./useDashboardNotifications";
import { notificationDate, relativeNotificationDate } from "./notificationPresentation.mjs";

export default function NotificationsSection() {
  const router = useRouter();
  const drawerId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const { data, error, refresh } = useNotificationResource("?summary=1&limit=10", { poll: true });
  const unread = data?.unreadCount ?? 0;
  const critical = data?.criticalCount ?? 0;

  useEffect(() => {
    const openNotification = ({ data }) => {
      if (data?.type !== "dashboard-notification-open") return;
      setOpen(false);
      router.push(notificationCenterHref(data.id));
    };
    const openLegacyLink = () => {
      if (window.location.hash === "#notifications") router.replace(NOTIFICATION_CENTER);
    };
    const frame = window.requestAnimationFrame(openLegacyLink);
    window.addEventListener("hashchange", openLegacyLink);
    navigator.serviceWorker?.addEventListener("message", openNotification);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", openLegacyLink);
      navigator.serviceWorker?.removeEventListener("message", openNotification);
    };
  }, [router]);

  function close() {
    setOpen(false);
    setActionError("");
  }

  async function markRead(id) {
    setBusy(true);
    setActionError("");
    try {
      await updateNotification(id ? { isRead: true } : { throughId: data.latestId }, id);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Tooltip title="Notifications">
        <IconButton
          aria-label={`Notifications${unread ? `, ${unread} unread` : ""}${critical ? `, ${critical} critical` : ""}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-controls={open ? drawerId : undefined}
          onClick={() => {
            setOpen(true);
            void refresh();
          }}
          sx={{ color: "inherit" }}
        >
          <Badge badgeContent={unread} color={critical ? "error" : "primary"} max={99}>
            <Badge color="error" variant="dot" invisible={!critical} anchorOrigin={{ vertical: "bottom", horizontal: "right" }}><NotificationsNoneOutlined /></Badge>
          </Badge>
        </IconButton>
      </Tooltip>
      <Drawer
        anchor="right"
        open={open}
        onClose={close}
        slotProps={{ paper: { id: drawerId, "aria-labelledby": `${drawerId}-title`, sx: { width: "min(100%, 430px)" } } }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 2.5, py: 2 }}>
          <Box>
            <Typography variant="h6" component="h2" id={`${drawerId}-title`} fontWeight={800}>Notifications</Typography>
            {data && <Typography variant="body2" color="text.secondary" aria-live="polite">{unread ? `${unread} unread` : "No unread notifications"}{critical > 0 && ` · ${critical} critical`}</Typography>}
          </Box>
          <IconButton aria-label="Close notifications" onClick={close}><Close /></IconButton>
        </Stack>
        <Divider />
        <Box sx={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
          {(error || actionError) && (
            <Alert severity="error" sx={{ m: 2 }} action={error && <Button color="inherit" size="small" onClick={refresh}>Retry</Button>}>
              {actionError || error}
            </Alert>
          )}
          {!data && !error && <Skeleton variant="rounded" height={88} sx={{ m: 2 }} aria-label="Loading notifications" role="status" />}
          {data?.notifications.length === 0 && <Typography color="text.secondary" sx={{ px: 2.5, py: 3 }}>No notifications yet.</Typography>}
          <List disablePadding aria-label="Recent notifications">
            {data?.notifications.map((note) => (
              <Box component="li" key={note.id} sx={{ display: "flex", alignItems: "center", borderBottom: 1, borderColor: "divider" }}>
                <ListItemButton component={Link} href={notificationCenterHref(note.id)} onClick={close} sx={{ minWidth: 0, px: 2.5, py: 1.75, alignItems: "flex-start", gap: 1.25 }}>
                  <Box aria-hidden="true" sx={{ width: 7, height: 7, flexShrink: 0, borderRadius: "50%", mt: 0.9, bgcolor: note.isRead ? "transparent" : "var(--color-primary, #166534)" }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2" fontWeight={note.isRead ? 500 : 800}>{note.title || "Notification"}</Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>{note.message}</Typography>
                    <Typography component="time" dateTime={note.lastOccurredAt || note.createdAt} title={notificationDate(note.lastOccurredAt || note.createdAt)} variant="caption" color="text.secondary">
                      {relativeNotificationDate(note.lastOccurredAt || note.createdAt)}
                    </Typography>
                    {note.priority === 0 && <Typography component="span" variant="caption" color="error.main" sx={{ ml: 1 }}>Critical</Typography>}
                    {!note.isRead && <Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}>Unread</Box>}
                  </Box>
                </ListItemButton>
                {!note.isRead && (
                  <Tooltip title="Mark read">
                    <span><IconButton aria-label={`Mark read · ${note.title || "Notification"}`} disabled={busy} onClick={() => markRead(note.id)} sx={{ mr: 1 }}><DraftsOutlined fontSize="small" /></IconButton></span>
                  </Tooltip>
                )}
              </Box>
            ))}
          </List>
        </Box>
        <Divider />
        <Stack spacing={0.75} sx={{ p: 2 }}>
          <Button component={Link} href={NOTIFICATION_CENTER} onClick={close} variant="contained" endIcon={<ArrowForward />}>Open notification center</Button>
          <Button disabled={!unread || !data?.latestId || busy} onClick={() => markRead()}>Mark all as read</Button>
          <Button component={Link} href={NOTIFICATION_SETTINGS} onClick={close} startIcon={<SettingsOutlined />}>Notification settings</Button>
        </Stack>
      </Drawer>
    </>
  );
}
