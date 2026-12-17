"use client";

import { useState } from "react";
import {
  Alert, Autocomplete, Box, Button, Chip, Divider, FormControlLabel, MenuItem,
  Skeleton, Stack, Switch, TextField, Typography,
} from "@mui/material";
import DashboardPushSettings from "../components/DashboardPushSettings";
import { NOTIFICATION_CATEGORIES, NOTIFICATION_PRIORITIES, notificationDate } from "../components/notificationPresentation.mjs";
import { notificationRequest, useNotificationResource } from "../components/useDashboardNotifications";

function unique(values) {
  return [...new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean))];
}

const RULE_FIELDS = [
  ["highValueOrderAmount", "High-value order amount", "Store currency", 1, 1000000],
  ["paidOrderGraceMinutes", "Paid order awaiting supplier", "Minutes", 1, 1440],
  ["supplierProcessingHours", "Supplier processing delay", "Hours", 1, 720],
  ["missingTrackingHours", "Tracking missing after dispatch", "Hours", 1, 720],
  ["unansweredSupportHours", "Support reply overdue", "Hours", 1, 720],
  ["failedPaymentRatePercent", "Failed payment rate", "Percent", 1, 100],
  ["failedPaymentSampleSize", "Failed payment rate minimum sample", "Payment attempts", 5, 1000],
  ["disputeDeadlineHours", "Dispute deadline warning", "Hours", 1, 720],
  ["revenueDeclinePercent", "Recorded sales change", "Percent", 1, 99],
  ["analyticsMinimumPaidOrders", "Sales comparison minimum sample", "Paid orders per period", 5, 1000],
];

function BusinessRules() {
  const rules = useNotificationResource("/rules");
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const values = draft ?? rules.data;

  async function save(event, reset = false) {
    event?.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const changes = Object.fromEntries(RULE_FIELDS.map(([key]) => [key, Number(values[key])]));
      const saved = await notificationRequest("/rules", "PATCH", reset ? { reset: true } : {
        ...changes, storeCurrency: values.storeCurrency.trim().toUpperCase(),
        storeTimezone: values.storeTimezone.trim(), revenueAlertsEnabled: values.revenueAlertsEnabled,
      });
      setDraft(saved);
      setMessage({ severity: "success", text: reset ? "Default thresholds restored." : "Thresholds saved." });
    } catch (error) {
      setMessage({ severity: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={1.5}>
      <Typography component="h3" variant="subtitle1" fontWeight={700}>Business alert thresholds</Typography>
      {message && <Alert severity={message.severity}>{message.text}</Alert>}
      {rules.error && <Alert severity="error" action={<Button onClick={rules.refresh} size="small">Retry</Button>}>{rules.error}</Alert>}
      {!values && !rules.error && <Skeleton variant="rounded" height={90} role="status" aria-label="Loading alert thresholds" />}
      {values && (
        <Stack component="form" spacing={1.5} onSubmit={save}>
          <FormControlLabel control={<Switch checked={Boolean(values.revenueAlertsEnabled)}
            onChange={(event) => setDraft({ ...values, revenueAlertsEnabled: event.target.checked })} />} label="Alert on changes in recorded sales" />
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
            <TextField label="Store currency" value={values.storeCurrency} size="small" required
              slotProps={{ htmlInput: { maxLength: 3, pattern: "[A-Za-z]{3}" } }}
              onChange={(event) => setDraft({ ...values, storeCurrency: event.target.value })} />
            <TextField label="Store time zone" value={values.storeTimezone} size="small" required
              onChange={(event) => setDraft({ ...values, storeTimezone: event.target.value })} />
            {RULE_FIELDS.map(([key, label, unit, min, max]) => (
              <TextField key={key} label={label} size="small" type="number" required value={values[key]} helperText={unit}
                slotProps={{ htmlInput: { min, max, step: 1 } }}
                onChange={(event) => setDraft({ ...values, [key]: event.target.value })} />
            ))}
          </Box>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button type="submit" variant="contained" disabled={busy || !draft}>Save thresholds</Button>
            <Button type="button" disabled={busy} onClick={() => save(null, true)}>Restore defaults</Button>
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}

export default function NotificationPreferences({ isOwner }) {
  const preferences = useNotificationResource("/preferences");
  const subscriptions = useNotificationResource("/devices");
  const catalog = useNotificationResource("/types");
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [deviceVersion, setDeviceVersion] = useState(0);
  const [message, setMessage] = useState(null);
  const values = draft ?? preferences.data;
  const eventNames = new Map((catalog.data?.types ?? []).map(({ type, label }) => [type, label || type]));

  function edit(name, value) {
    setMessage(null);
    setDraft({ ...values, [name]: value });
  }

  async function save(event, reset = false) {
    event?.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const saved = await notificationRequest("/preferences", "PATCH", reset ? { reset: true } : {
        pushEnabled: values.pushEnabled,
        ...(typeof values.inAppEnabled === "boolean" && { inAppEnabled: values.inAppEnabled }),
        minimumPriority: Number(values.minimumPriority),
        timezone: values.timezone.trim(),
        quietStart: values.quietStart || null,
        quietEnd: values.quietEnd || null,
        criticalOverride: values.criticalOverride,
        mutedCategories: unique(values.mutedCategories || []),
        mutedEvents: unique(values.mutedEvents || []),
        ...(isOwner && {
          dailySummary: Boolean(values.dailySummary),
          weeklySummary: Boolean(values.weeklySummary),
          monthlySummary: Boolean(values.monthlySummary),
        }),
      });
      setDraft(saved);
      setMessage({ severity: "success", text: reset ? "Default preferences restored." : "Preferences saved." });
    } catch (error) {
      setMessage({ severity: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  async function removeDevice(device) {
    setBusy(true);
    setMessage(null);
    try {
      await notificationRequest(`/devices/${encodeURIComponent(device.id)}`, "DELETE");
      if (device.currentSession) setDeviceVersion((count) => count + 1);
      setMessage({ severity: "success", text: "Device removed." });
    } catch (error) {
      setMessage({ severity: "error", text: error.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={2} sx={{ pt: 1 }}>
      {message && <Alert severity={message.severity}>{message.text}</Alert>}
      {preferences.error && (
        <Alert severity="error" action={<Button onClick={preferences.refresh} size="small">Retry</Button>}>{preferences.error}</Alert>
      )}
      {!values && !preferences.error && <Skeleton variant="rounded" height={160} role="status" aria-label="Loading preferences" />}
      {values && (
        <Stack component="form" spacing={1.75} onSubmit={save}>
          <Typography component="h3" variant="subtitle1" fontWeight={700}>Push preferences</Typography>
          {typeof values.inAppEnabled === "boolean" && (
            <FormControlLabel control={<Switch checked={values.inAppEnabled} onChange={(event) => edit("inAppEnabled", event.target.checked)} />} label="Include noncritical alerts in the dashboard" />
          )}
          <FormControlLabel control={<Switch checked={Boolean(values.pushEnabled)} onChange={(event) => edit("pushEnabled", event.target.checked)} />} label="Send browser push alerts" />
          <FormControlLabel control={<Switch checked={Boolean(values.criticalOverride)} onChange={(event) => edit("criticalOverride", event.target.checked)} />} label="Allow critical alerts through quiet hours and mute filters" />
          <TextField select label="Lowest priority to send" size="small" value={values.minimumPriority}
            onChange={(event) => edit("minimumPriority", event.target.value)}>
            {NOTIFICATION_PRIORITIES.map((priority, index) => <MenuItem value={index} key={priority}>{priority}</MenuItem>)}
          </TextField>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField label="Quiet hours start" type="time" size="small" fullWidth value={values.quietStart || ""}
              onChange={(event) => edit("quietStart", event.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField label="Quiet hours end" type="time" size="small" fullWidth value={values.quietEnd || ""}
              onChange={(event) => edit("quietEnd", event.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
          </Stack>
          <TextField label="Time zone" size="small" value={values.timezone} required
            onChange={(event) => edit("timezone", event.target.value)} helperText="For example, America/New_York or UTC." />
          <Autocomplete
            multiple
            size="small"
            options={Object.keys(NOTIFICATION_CATEGORIES)}
            value={values.mutedCategories || []}
            onChange={(_event, selected) => edit("mutedCategories", selected)}
            getOptionLabel={(category) => NOTIFICATION_CATEGORIES[category] || category}
            renderInput={(params) => <TextField {...params} label="Muted push categories" />}
          />
          <Autocomplete
            multiple freeSolo size="small"
            options={[...eventNames.keys()]}
            value={values.mutedEvents || []}
            onChange={(_event, selected) => edit("mutedEvents", selected)}
            getOptionLabel={(event) => eventNames.get(event) || event}
            renderInput={(params) => <TextField {...params} label="Muted alert types" helperText="Select an alert type or enter its event identifier." />}
          />
          {isOwner && (
            <Box component="fieldset" sx={{ m: 0, borderColor: "divider", borderRadius: 1 }}>
              <Typography component="legend" variant="subtitle2">In-app summaries</Typography>
              {[["dailySummary", "Daily"], ["weeklySummary", "Weekly"], ["monthlySummary", "Monthly"]].map(([key, label]) => (
                <FormControlLabel key={key} label={label} control={<Switch checked={Boolean(values[key])}
                  onChange={(event) => edit(key, event.target.checked)} />} />
              ))}
            </Box>
          )}
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button type="submit" variant="contained" disabled={busy || !draft}>Save preferences</Button>
            <Button type="button" disabled={busy} onClick={() => save(null, true)}>Restore defaults</Button>
          </Stack>
        </Stack>
      )}
      <Divider />
      <Box sx={{ mx: -2.5 }}>
        <DashboardPushSettings key={deviceVersion} />
      </Box>
      <Divider />
      <Stack spacing={1}>
        <Typography component="h3" variant="subtitle1" fontWeight={700}>Registered devices</Typography>
        {subscriptions.error && <Alert severity="error" action={<Button onClick={subscriptions.refresh} size="small">Retry</Button>}>{subscriptions.error}</Alert>}
        {!subscriptions.data && !subscriptions.error && <Skeleton variant="rounded" height={46} role="status" aria-label="Loading devices" />}
        {subscriptions.data?.devices?.length === 0 && <Typography color="text.secondary" variant="body2">No registered devices.</Typography>}
        {subscriptions.data?.devices?.map((device) => (
          <Stack key={device.id} direction="row" gap={1} alignItems="center" justifyContent="space-between" sx={{ py: 1, borderBottom: 1, borderColor: "divider" }}>
            <Box sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
              <Stack direction="row" alignItems="center" gap={0.75} flexWrap="wrap">
                <Typography variant="body2" fontWeight={700}>{device.label || "Browser device"}</Typography>
                {device.currentSession && <Chip size="small" label="Current session" />}
                {device.active === false && <Chip size="small" variant="outlined" label="Inactive" />}
              </Stack>
              <Typography variant="caption" color="text.secondary">{notificationDate(device.updatedAt)}</Typography>
            </Box>
            <Button size="small" color="inherit" disabled={busy} aria-label={`Remove ${device.label || "browser device"}`} onClick={() => removeDevice(device)}>Remove</Button>
          </Stack>
        ))}
      </Stack>
      {isOwner && <><Divider /><BusinessRules /></>}
    </Stack>
  );
}
