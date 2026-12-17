"use client";

import Link from "next/link";
import { useId, useState } from "react";
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  MenuItem, Skeleton, Stack, TextField, Typography,
} from "@mui/material";
import ArrowForward from "@mui/icons-material/ArrowForward";
import Close from "@mui/icons-material/Close";
import { localNotificationDestination, NOTIFICATION_CATEGORIES, NOTIFICATION_PRIORITIES, notificationDate, notificationIsSnoozed } from "../components/notificationPresentation.mjs";

function destinationLabel(pathname) {
  if (pathname.startsWith("/dashboard/tikects/")) return "Open ticket";
  return {
    "/dashboard/orders": "View orders",
    "/dashboard/reviews": "Review submissions",
    "/dashboard/products": "Review products",
    "/dashboard/finance": "Review finance",
    "/dashboard/cj-sandbox": "Review supplier",
    "/dashboard/integrations": "Review integrations",
  }[pathname] || "Open related page";
}

function IncidentActions({ item, assignees, currentUserId, busy, update }) {
  const [assignment, setAssignment] = useState("");
  const assignee = assignees.find(({ id }) => id === item.assignedUserId);
  const selfAssigned = Boolean(currentUserId && item.assignedUserId === currentUserId);
  return (
    <Stack spacing={1}>
      <Box>
        <Typography variant="subtitle2" fontWeight={700}>Incident</Typography>
        <Typography variant="body2" color="text.secondary">
          {item.resolvedAt ? `Resolved ${notificationDate(item.resolvedAt)}`
            : item.acknowledgedAt ? `Acknowledged ${notificationDate(item.acknowledgedAt)}` : "Awaiting acknowledgement"}
          {selfAssigned ? " · Assigned to you" : assignee ? ` · Assigned to ${assignee.label}` : item.assignedUserId ? " · Assigned" : " · Unassigned"}
        </Typography>
      </Box>
      {!item.resolvedAt && (
        <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap">
          {!item.acknowledgedAt && <Button disabled={busy} onClick={() => update({ acknowledge: true })}>Acknowledge</Button>}
          {currentUserId && (!item.assignedUserId || selfAssigned) && (
            <Button disabled={busy} onClick={() => update({ assignedUserId: selfAssigned ? null : currentUserId })}>{selfAssigned ? "Unassign" : "Assign to me"}</Button>
          )}
          <Button variant="outlined" disabled={busy} onClick={() => update({ resolve: true })}>Resolve incident</Button>
        </Stack>
      )}
      {!item.resolvedAt && assignees.length > 0 && (
        <Stack direction="row" spacing={1}>
          <TextField select label="Assign to" size="small" value={assignment} onChange={(event) => setAssignment(event.target.value)} sx={{ minWidth: 160 }}>
            <MenuItem value="">Select staff</MenuItem>
            {assignees.map(({ id, label }) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
          </TextField>
          <Button disabled={busy || !assignment} onClick={() => update({ assignedUserId: Number(assignment) })}>Assign</Button>
        </Stack>
      )}
    </Stack>
  );
}

export default function NotificationDetail({ open, item, assignees = [], error, busy, close, retry, update, currentUserId }) {
  const titleId = useId();
  const destination = localNotificationDestination(item?.path);
  const snoozed = notificationIsSnoozed(item?.snoozedUntil);
  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm" aria-labelledby={titleId}>
      <DialogTitle id={titleId} sx={{ pr: 7, overflowWrap: "anywhere" }}>
        {item?.title || "Notification"}
        <IconButton aria-label="Close notification" onClick={close} sx={{ position: "absolute", right: 12, top: 12 }}><Close /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" action={retry && <Button size="small" color="inherit" onClick={retry}>Retry</Button>} sx={{ mb: 1.5 }}>{error}</Alert>}
        {!item && !error && <Skeleton variant="rounded" height={88} role="status" aria-label="Loading notification" />}
        {item && (
          <Stack spacing={2}>
            <Stack direction="row" alignItems="center" spacing={0.75} useFlexGap flexWrap="wrap">
              <Chip size="small" color={item.priority === 0 ? "error" : item.priority === 1 ? "warning" : "default"} label={NOTIFICATION_PRIORITIES[item.priority] || "Normal"} />
              {item.category && <Chip size="small" variant="outlined" label={NOTIFICATION_CATEGORIES[item.category] || item.category} />}
              <Chip size="small" variant="outlined" label={item.isVisible ? (item.isRead ? "Read" : "Unread") : "Archived"} />
              {item.occurrenceCount > 1 && <Chip size="small" variant="outlined" label={`${item.occurrenceCount} occurrences`} />}
            </Stack>
            <Typography variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.message}</Typography>
            {item.why && <Typography variant="body2" color="text.secondary">{item.why}</Typography>}
            {item.recommendedAction && <Typography variant="body2">{item.recommendedAction}</Typography>}
            <Stack spacing={0.5}>
              <Typography variant="caption" color="text.secondary">Occurred {notificationDate(item.createdAt)}</Typography>
              {item.occurrenceCount > 1 && <Typography variant="caption" color="text.secondary">Latest occurrence {notificationDate(item.lastOccurredAt)}</Typography>}
              {snoozed && <Typography variant="caption" color="text.secondary">Snoozed until {notificationDate(item.snoozedUntil)}</Typography>}
              {item.eventType && <Typography variant="caption" color="text.secondary">{item.eventType}</Typography>}
            </Stack>
            {item.requiresAction && <IncidentActions key={item.id} item={item} assignees={assignees} currentUserId={currentUserId} busy={busy} update={update} />}
          </Stack>
        )}
      </DialogContent>
      {item && (
        <DialogActions sx={{ flexWrap: "wrap", gap: 0.75, px: 2, py: 1.5 }}>
          {item.isVisible && <Button disabled={busy} onClick={() => update({ isRead: !item.isRead })}>{item.isRead ? "Mark unread" : "Mark read"}</Button>}
          <Button color="inherit" disabled={busy} onClick={() => update({ isVisible: !item.isVisible })}>{item.isVisible ? "Archive" : "Restore"}</Button>
          {item.isVisible && !item.resolvedAt && (
            <Button disabled={busy} onClick={() => update({ snoozedUntil: snoozed ? null : new Date(Date.now() + 3600000).toISOString() })}>
              {snoozed ? "End snooze" : "Snooze 1 hour"}
            </Button>
          )}
          {destination && <Button component={Link} href={destination.href} variant="contained" endIcon={<ArrowForward />}>{item.actionLabel || destinationLabel(destination.pathname)}</Button>}
        </DialogActions>
      )}
    </Dialog>
  );
}
