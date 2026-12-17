const sql = require("mssql");

const DEFAULT_PREFERENCES = Object.freeze({
  pushEnabled: true,
  inAppEnabled: true,
  minimumPriority: 1,
  timezone: "UTC",
  quietStart: null,
  quietEnd: null,
  criticalOverride: true,
  mutedCategories: Object.freeze([]),
  mutedEvents: Object.freeze([]),
  dailySummary: false,
  weeklySummary: false,
  monthlySummary: false,
});

const BUSINESS_RULES = Object.freeze({
  highValueOrderAmount: [150, 1, 1000000],
  paidOrderGraceMinutes: [15, 1, 1440],
  supplierProcessingHours: [72, 1, 720],
  missingTrackingHours: [72, 1, 720],
  unansweredSupportHours: [12, 1, 720],
  failedPaymentRatePercent: [25, 1, 100],
  failedPaymentSampleSize: [20, 5, 1000],
  minimumContributionMarginPercent: [30, 0, 100],
  disputeDeadlineHours: [72, 1, 720],
  revenueDeclinePercent: [30, 1, 99],
  analyticsMinimumPaidOrders: [20, 5, 1000],
});
const DEFAULT_RULES = Object.freeze({
  ...Object.fromEntries(Object.entries(BUSINESS_RULES).map(([key, [value]]) => [key, value])),
  storeCurrency: "USD",
  storeTimezone: "UTC",
  revenueAlertsEnabled: false,
});
const clockFormatters = new Map();

function parseSettings(value, defaults) {
  try {
    const stored = value ? JSON.parse(value) : {};
    return { ...defaults, ...stored };
  } catch {
    return { ...defaults };
  }
}

function validTimezone(value) {
  if (typeof value !== "string" || value.length > 100 || !/^[A-Za-z0-9_+/-]+$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function validMuteList(values, maximum) {
  return Array.isArray(values) && values.length <= maximum
    && values.every((value) => typeof value === "string" && /^[a-z][a-z0-9_.]{0,99}$/.test(value));
}

function validatePreferenceChange(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  if (input.reset === true) return Object.keys(input).length === 1;
  return Object.entries(input).every(([key, value]) => {
    switch (key) {
      case "pushEnabled":
      case "inAppEnabled":
      case "dailySummary":
      case "weeklySummary":
      case "monthlySummary":
      case "criticalOverride": return typeof value === "boolean";
      case "minimumPriority": return Number.isInteger(value) && value >= 0 && value <= 3;
      case "timezone": return validTimezone(value);
      case "quietStart":
      case "quietEnd": return value === null || (typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
      case "mutedCategories": return validMuteList(value, 30);
      case "mutedEvents": return validMuteList(value, 150);
      default: return false;
    }
  });
}

function validateRuleChange(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  if (input.reset === true) return Object.keys(input).length === 1;
  return Object.entries(input).every(([key, value]) => {
    if (key === "storeCurrency") return typeof value === "string" && /^[A-Z]{3}$/.test(value);
    if (key === "storeTimezone") return validTimezone(value);
    if (key === "revenueAlertsEnabled") return typeof value === "boolean";
    const bounds = Object.hasOwn(BUSINESS_RULES, key) && BUSINESS_RULES[key];
    return bounds && Number.isSafeInteger(value) && value >= bounds[1] && value <= bounds[2];
  });
}

function preferencesFromRow(row) {
  return parseSettings(row?.SettingsJson, DEFAULT_PREFERENCES);
}

function readPreferences(pool, userId, lock = false) {
  return pool.request().input("UserId", sql.Int, userId)
    .query(`SELECT SettingsJson FROM dbo.DashboardNotificationPreferences ${lock ? "WITH (UPDLOCK, HOLDLOCK)" : ""} WHERE UserId = @UserId`)
    .then(({ recordset }) => preferencesFromRow(recordset[0]));
}

async function savePreferences(pool, userId, change) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const next = change.reset ? DEFAULT_PREFERENCES : { ...await readPreferences(tx, userId, true), ...change };
    if (Boolean(next.quietStart) !== Boolean(next.quietEnd) || (next.quietStart && next.quietStart === next.quietEnd)) {
      await tx.rollback();
      return null;
    }
    await tx.request()
      .input("UserId", sql.Int, userId)
      .input("Settings", sql.NVarChar(sql.MAX), JSON.stringify(next))
      .query(`MERGE dbo.DashboardNotificationPreferences WITH (HOLDLOCK) AS target
        USING (SELECT @UserId AS UserId) AS source ON target.UserId = source.UserId
        WHEN MATCHED THEN UPDATE SET SettingsJson = @Settings, UpdatedAt = SYSUTCDATETIME()
        WHEN NOT MATCHED THEN INSERT (UserId, SettingsJson) VALUES (@UserId, @Settings);`);
    await tx.commit();
    return next;
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

function readRules(pool, lock = false) {
  return pool.request().query(`SELECT SettingsJson FROM dbo.DashboardNotificationJobs
    ${lock ? "WITH (UPDLOCK, HOLDLOCK)" : ""} WHERE JobName = 'business-rules'`)
    .then(({ recordset }) => parseSettings(recordset[0]?.SettingsJson, DEFAULT_RULES));
}

async function saveRules(pool, change) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const next = change.reset ? DEFAULT_RULES : { ...await readRules(tx, true), ...change };
    await tx.request().input("Settings", sql.NVarChar(sql.MAX), JSON.stringify(next))
      .query("UPDATE dbo.DashboardNotificationJobs SET SettingsJson = @Settings WHERE JobName = 'business-rules'");
    await tx.commit();
    return next;
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

function quietHour(preferences, now) {
  const { quietStart, quietEnd, timezone } = preferences;
  if (!quietStart || !quietEnd) return false;
  if (!clockFormatters.has(timezone)) {
    if (clockFormatters.size >= 100) clockFormatters.clear();
    clockFormatters.set(timezone, new Intl.DateTimeFormat("en-GB", {
      timeZone: validTimezone(timezone) ? timezone : "UTC",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }));
  }
  const local = clockFormatters.get(timezone).format(now);
  return quietStart < quietEnd ? local >= quietStart && local < quietEnd : local >= quietStart || local < quietEnd;
}

function pushDecision(preferences, event, now = new Date()) {
  if (!preferences.pushEnabled) return "disabled";
  if (event.isTest) return "send";
  if (event.priority === 0 && preferences.criticalOverride) return "send";
  if (event.priority > preferences.minimumPriority || preferences.mutedEvents.includes(event.eventType)
      || preferences.mutedCategories.includes(event.category)) return "muted";
  return quietHour(preferences, now) ? "quiet_hours" : "send";
}

module.exports = {
  DEFAULT_PREFERENCES, DEFAULT_RULES, preferencesFromRow, pushDecision,
  readPreferences, readRules, savePreferences, saveRules, validatePreferenceChange, validateRuleChange,
};
