"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Alert, Box, Button, Card, Checkbox, Chip, Dialog, DialogContent, DialogTitle, Divider, IconButton,
  InputAdornment, List, ListItem, ListItemButton, MenuItem, Skeleton, Stack, Tab, Tabs, TextField,
  Tooltip, Typography,
} from "@mui/material";
import Close from "@mui/icons-material/Close";
import DoneAll from "@mui/icons-material/DoneAll";
import NotificationsNoneOutlined from "@mui/icons-material/NotificationsNoneOutlined";
import Refresh from "@mui/icons-material/Refresh";
import Search from "@mui/icons-material/Search";
import SettingsOutlined from "@mui/icons-material/SettingsOutlined";
import {
  NOTIFICATION_CATEGORIES, NOTIFICATION_PRIORITIES, notificationDate, relativeNotificationDate,
} from "../components/notificationPresentation.mjs";
import {
  NOTIFICATION_CENTER, NOTIFICATION_SETTINGS, notificationCenterHref, updateNotification, useNotificationResource,
} from "../components/useDashboardNotifications";
import NotificationDetail from "./NotificationDetail";
import NotificationPreferences from "./NotificationPreferences";

const PAGE_SIZE = 20;
const VIEWS = [
  ["all", "All"], ["unread", "Unread"], ["critical", "Critical"], ["action", "Requires action"],
  ["assigned", "Assigned to me"], ["snoozed", "Snoozed"], ["resolved", "Resolved"], ["archived", "Archived"],
];
const EMPTY_FILTERS = { category: "", priority: "", from: "", to: "" };
const primary = "var(--color-primary, #166534)";

function NotificationRow({ item, selected, onCheck }) {
  const title = item.title || "Notification";
  const timestamp = item.lastOccurredAt || item.createdAt;
  return (
    <ListItem disablePadding divider sx={{ alignItems: "center", pl: { xs: 0.5, sm: 1.5 }, bgcolor: !item.isRead && item.isVisible ? "action.hover" : undefined }}>
      <Checkbox size="small" checked={selected} onChange={onCheck} slotProps={{ input: { "aria-label": `Select ${title}` } }} />
      <ListItemButton component={Link} href={notificationCenterHref(item.id)} scroll={false} sx={{ minWidth: 0, py: 1.5, px: { xs: 0.75, sm: 1.5 }, gap: 1.25, alignItems: "flex-start" }}>
        <Box aria-hidden="true" sx={{ width: 7, height: 7, flexShrink: 0, borderRadius: "50%", mt: 0.9, bgcolor: item.isRead ? "transparent" : primary }} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Stack direction="row" alignItems="center" gap={0.75} flexWrap="wrap">
            <Typography component="h2" variant="subtitle2" fontWeight={item.isRead ? 600 : 800} sx={{ overflowWrap: "anywhere" }}>{title}</Typography>
            {!item.isRead && <Box component="span" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}>Unread</Box>}
            {item.priority === 0 && <Chip label="Critical" color="error" size="small" />}
            {item.priority === 1 && <Chip label="High" color="warning" variant="outlined" size="small" />}
          </Stack>
          <Typography variant="body2" color="text.secondary" noWrap>{item.message}</Typography>
          <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap">
            {timestamp && (
              <Typography component="time" dateTime={timestamp} title={notificationDate(timestamp)} variant="caption" color="text.secondary">
                {relativeNotificationDate(timestamp)}
              </Typography>
            )}
            {item.category && <Typography variant="caption" color="text.secondary">{NOTIFICATION_CATEGORIES[item.category] || item.category}</Typography>}
            {item.occurrenceCount > 1 && <Typography variant="caption" color="text.secondary">{item.occurrenceCount} occurrences</Typography>}
            {item.resolvedAt && <Typography variant="caption" color="success.main">Resolved</Typography>}
          </Stack>
        </Box>
      </ListItemButton>
    </ListItem>
  );
}

function Filters({ filters, change, search, setSearch, refresh }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "minmax(180px, 2fr) repeat(4, minmax(0, 1fr)) auto" }, gap: 1, p: { xs: 1.5, sm: 2 }, alignItems: "center" }}>
      <TextField size="small" type="search" placeholder="Search notifications" value={search} onChange={(event) => setSearch(event.target.value)}
        slotProps={{
          htmlInput: { "aria-label": "Search notifications", maxLength: 120 },
          input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> },
        }}
        sx={{ gridColumn: { xs: "1 / -1", md: "auto" } }}
      />
      <TextField select label="Category" size="small" value={filters.category} onChange={(event) => change("category", event.target.value)}>
        <MenuItem value="">All categories</MenuItem>
        {Object.entries(NOTIFICATION_CATEGORIES).map(([key, title]) => <MenuItem value={key} key={key}>{title}</MenuItem>)}
      </TextField>
      <TextField select label="Priority" size="small" value={filters.priority} onChange={(event) => change("priority", event.target.value)}>
        <MenuItem value="">All priorities</MenuItem>
        {NOTIFICATION_PRIORITIES.map((label, index) => <MenuItem value={String(index)} key={label}>{label}</MenuItem>)}
      </TextField>
      <TextField type="date" label="From date" size="small" value={filters.from} onChange={(event) => change("from", event.target.value)}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: filters.to || undefined } }} />
      <TextField type="date" label="Through date" size="small" value={filters.to} onChange={(event) => change("to", event.target.value)}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: filters.from || undefined } }} />
      <Tooltip title="Refresh notifications"><IconButton aria-label="Refresh notifications" onClick={refresh} sx={{ justifySelf: "start" }}><Refresh fontSize="small" /></IconButton></Tooltip>
    </Box>
  );
}

export default function NotificationCenter({ currentUserId, isOwner }) {
  const params = useSearchParams();
  const requestedId = Number(params.get("notification"));
  const selectedId = notificationCenterHref(requestedId) === NOTIFICATION_CENTER ? null : requestedId;
  const settingsOpen = params.get("settings") === "1";
  const [status, setStatus] = useState("all");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [cursors, setCursors] = useState([null]);
  const [checked, setChecked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const before = cursors.at(-1);
  const pageQuery = new URLSearchParams({ summary: "1", status, limit: String(PAGE_SIZE), q: query });
  for (const [key, value] of Object.entries(filters)) if (value) pageQuery.set(key, value);
  if (before !== null) pageQuery.set("before", String(before));
  const dateError = filters.from && filters.to && filters.from > filters.to;
  const feed = useNotificationResource(dateError ? null : `?${pageQuery}`, { poll: true });
  const detail = useNotificationResource(selectedId === null ? null : `/${selectedId}`);
  const items = feed.data?.notifications ?? [];
  const selected = detail.data?.notification ?? detail.data ?? (detail.error ? undefined : items.find((note) => note.id === selectedId));
  const checkedIds = items.filter((item) => checked.includes(item.id)).map((item) => item.id);
  const unread = feed.data?.unreadCount;
  const critical = feed.data?.criticalCount;

  useEffect(() => {
    const next = search.trim();
    if (next === query) return;
    const timer = window.setTimeout(() => {
      setQuery(next);
      setCursors([null]);
      setChecked([]);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search, query]);

  function selectPage(next) {
    setCursors(next);
    setChecked([]);
  }

  function editFilter(key, value) {
    setFilters((previous) => ({ ...previous, [key]: value }));
    selectPage([null]);
  }

  async function update(body, id) {
    setBusy(true);
    setActionError("");
    try {
      await updateNotification(body, id);
      if (body.ids) setChecked([]);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusy(false);
    }
  }

  function closeOverlay(key) {
    const next = new URLSearchParams(params.toString());
    next.delete(key);
    setActionError("");
    window.history.replaceState(null, "", next.size ? `${NOTIFICATION_CENTER}?${next}` : NOTIFICATION_CENTER);
  }

  const filtered = query || Object.values(filters).some(Boolean);
  const resultsError = feed.error || (selectedId === null ? actionError : "");

  return (
    <Box component="section" aria-labelledby="notifications-title" sx={{ maxWidth: 1260, mx: "auto", px: { xs: 1.5, sm: 2.5, md: 4 }, py: { xs: 2.5, md: 4 } }}>
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }} spacing={2} sx={{ mb: 2.5 }}>
        <Box>
          <Typography component="h1" id="notifications-title" fontWeight={850} sx={{ fontSize: { xs: "1.75rem", md: "2.25rem" }, letterSpacing: "-0.04em", lineHeight: 1.15 }}>
            Notifications
          </Typography>
          <Stack direction="row" alignItems="center" spacing={0.75} sx={{ mt: 0.75 }} aria-live="polite">
            <Typography variant="body2" color="text.secondary">{unread === undefined ? "Store activity" : `${unread} unread`}</Typography>
            {critical > 0 && <Chip color="error" size="small" label={`${critical} critical`} />}
          </Stack>
        </Box>
        <Stack direction="row" gap={0.75} flexWrap="wrap">
          <Button startIcon={<DoneAll />} disabled={!unread || !feed.data?.latestId || busy} onClick={() => update({ throughId: feed.data.latestId })}>Mark all read</Button>
          <Button component={Link} href={NOTIFICATION_SETTINGS} scroll={false} variant="outlined" startIcon={<SettingsOutlined />}>Settings</Button>
        </Stack>
      </Stack>
      <Card variant="outlined" component="section" aria-label="Notification inbox" sx={{ borderRadius: 3, borderColor: "divider", bgcolor: "background.paper" }}>
        <Tabs
          value={status} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label="Notification views"
          onChange={(_event, value) => { setStatus(value); selectPage([null]); }}
          sx={{ px: 0.75, "& .MuiTab-root": { minWidth: 0, px: 1.5, textTransform: "none", fontWeight: 700 } }}
        >
          {VIEWS.map(([value, label]) => <Tab key={value} value={value} label={label} id={`notifications-tab-${value}`} aria-controls="notification-results" />)}
        </Tabs>
        <Divider />
        <Filters filters={filters} change={editFilter} search={search} setSearch={setSearch} refresh={feed.refresh} />
        <Divider />
        {items.length > 0 && (
          <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" alignItems="center" sx={{ px: { xs: 0.5, sm: 1.5 }, py: 0.5 }}>
            <Checkbox size="small" checked={checkedIds.length === items.length} indeterminate={checkedIds.length > 0 && checkedIds.length < items.length}
              onChange={(event) => setChecked(event.target.checked ? items.map((item) => item.id) : [])}
              slotProps={{ input: { "aria-label": "Select all notifications on this page" } }} />
            {checkedIds.length > 0 ? (
              <>
                <Typography variant="body2" sx={{ mr: 1 }}>{checkedIds.length} selected</Typography>
                <Button size="small" disabled={busy} onClick={() => update({ ids: checkedIds, changes: { isRead: true } })}>Mark read</Button>
                <Button size="small" disabled={busy} onClick={() => update({ ids: checkedIds, changes: { isRead: false } })}>Mark unread</Button>
                <Button size="small" disabled={busy} onClick={() => update({ ids: checkedIds, changes: { isVisible: status === "archived" } })}>
                  {status === "archived" ? "Restore" : "Archive"}
                </Button>
              </>
            ) : <Typography variant="body2" color="text.secondary">Select notifications</Typography>}
          </Stack>
        )}
        <Box id="notification-results" role="tabpanel" aria-labelledby={`notifications-tab-${status}`} aria-busy={busy || (!feed.data && !feed.error && !dateError)}>
          {dateError && <Alert severity="warning" sx={{ m: 2 }}>The through date must be on or after the from date.</Alert>}
          {resultsError && <Alert severity="error" sx={{ m: 2 }}>{resultsError}</Alert>}
          {!feed.data && !feed.error && !dateError && (
            <Stack spacing={1.5} sx={{ p: 2.5 }} role="status" aria-label="Loading notifications">
              <Skeleton variant="rounded" height={58} /><Skeleton variant="rounded" height={58} /><Skeleton variant="rounded" height={58} />
            </Stack>
          )}
          {feed.data && items.length === 0 && (
            <Stack alignItems="center" spacing={1.25} sx={{ px: 2, py: 6, textAlign: "center" }}>
              <NotificationsNoneOutlined sx={{ bgcolor: "action.hover", borderRadius: 2, color: primary, boxSizing: "content-box", p: 1 }} />
              <Typography variant="body1" fontWeight={700}>{filtered ? "No notifications match these filters." : "No notifications in this view."}</Typography>
              {filtered && <Button onClick={() => { setFilters(EMPTY_FILTERS); setSearch(""); setQuery(""); selectPage([null]); }}>Clear filters</Button>}
            </Stack>
          )}
          <List disablePadding aria-label={`${VIEWS.find(([value]) => value === status)[1]} notifications`}>
            {items.map((item) => (
              <NotificationRow key={item.id} item={item} selected={checkedIds.includes(item.id)}
                onCheck={(event) => setChecked((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} />
            ))}
          </List>
        </Box>
        {(cursors.length > 1 || feed.data?.nextCursor) && (
          <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 2, py: 1 }}>
            <Button size="small" disabled={cursors.length === 1 || busy} onClick={() => selectPage(cursors.slice(0, -1))}>Newer</Button>
            <Typography variant="caption" color="text.secondary">Page {cursors.length}</Typography>
            <Button size="small" disabled={!feed.data?.nextCursor || busy} onClick={() => selectPage([...cursors, feed.data.nextCursor])}>Older</Button>
          </Stack>
        )}
      </Card>
      <NotificationDetail
        open={selectedId !== null && !settingsOpen}
        item={selected}
        assignees={detail.data?.assignees}
        error={actionError || detail.error}
        retry={detail.error ? detail.refresh : undefined}
        close={() => closeOverlay("notification")}
        busy={busy}
        update={(body) => update(body, selectedId)}
        currentUserId={currentUserId}
      />
      <Dialog open={settingsOpen} onClose={() => closeOverlay("settings")} fullWidth maxWidth="sm" aria-labelledby="notification-settings-title">
        <DialogTitle id="notification-settings-title">
          Notification settings
          <IconButton aria-label="Close settings" onClick={() => closeOverlay("settings")} sx={{ position: "absolute", right: 12, top: 12 }}><Close /></IconButton>
        </DialogTitle>
        <DialogContent dividers><NotificationPreferences isOwner={isOwner} /></DialogContent>
      </Dialog>
    </Box>
  );
}
