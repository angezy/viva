const sql = require("mssql");
const { createDashboardNotification } = require("./dashboardNotifications");
const { preferencesFromRow } = require("./notificationPreferences");

function localParts(instant, timeZone, hour = false) {
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    ...(hour ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : {}),
  });
  return Object.fromEntries(format.formatToParts(instant).filter((part) => part.type !== "literal")
    .map((part) => [part.type, Number(part.value)]));
}

function localMidnight(day, zone) {
  const target = day.getTime();
  let guess = target;
  for (let tries = 0; tries < 4; tries += 1) {
    const { year, month, day: date, hour, minute } = localParts(new Date(guess), zone, true);
    const delta = target - Date.UTC(year, month - 1, date, hour, minute);
    if (delta === 0) return new Date(guess);
    guess += delta;
  }
  return null;
}

function periodWindows(now, zone) {
  const { year, month, day } = localParts(now, zone);
  const today = new Date(Date.UTC(year, month - 1, day));
  const shift = (date, days) => new Date(date.getTime() + days * 86_400_000);
  const week = shift(today, -((today.getUTCDay() + 6) % 7));
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const windows = {
    daily: [shift(today, -1), today],
    weekly: [shift(week, -7), week],
    monthly: [new Date(Date.UTC(year, month - 2, 1)), monthStart],
    comparison: [shift(today, -14), shift(today, -7), today],
  };
  return Object.fromEntries(Object.entries(windows).map(([name, dates]) => {
    const bounds = dates.map((date) => localMidnight(date, zone));
    return [name, bounds.every(Boolean) ? bounds : null];
  }));
}

async function aggregate(pool, currency, start, end, split = start) {
  const { recordset } = await pool.request()
    .input("Currency", sql.Char(3), currency)
    .input("StartAt", sql.DateTime2, start)
    .input("EndAt", sql.DateTime2, end)
    .input("SplitAt", sql.DateTime2, split).query(`
      SELECT CASE WHEN o.CreatedAt < @SplitAt THEN 0 ELSE 1 END AS Period,
        COUNT_BIG(*) AS PaidCount,
        CONVERT(VARCHAR(45), SUM(o.TotalAmount - o.RefundedAmount)) AS Sales
      FROM [Commerce].[Orders] o
      WHERE o.Currency = @Currency AND o.CreatedAt >= @StartAt AND o.CreatedAt < @EndAt
        AND o.OrderStatus <> N'Cancelled' AND o.PaymentStatus IN (N'Paid', N'PartiallyRefunded', N'Refunded')
      GROUP BY CASE WHEN o.CreatedAt < @SplitAt THEN 0 ELSE 1 END
    `);
  return recordset;
}

function minorUnits(value) {
  if (typeof value !== "string" || !/^-?\d+\.\d{4}$/.test(value)) return null;
  return BigInt(value.replace(".", ""));
}

function revenueChange(rows, minimum, threshold) {
  const prior = rows.find((row) => row.Period === 0);
  const current = rows.find((row) => row.Period === 1);
  if (!prior || !current || Number(prior.PaidCount) < minimum || Number(current.PaidCount) < minimum) return null;
  const previous = minorUnits(prior.Sales);
  const latest = minorUnits(current.Sales);
  if (previous === null || latest === null || previous <= 0n || latest < 0n) return null;
  const change = ((latest - previous) * 100n) / previous;
  return change <= -BigInt(threshold) ? { id: "analytics.revenue_drop", percent: String(-change) }
    : change >= BigInt(threshold) ? { id: "analytics.revenue_growth", percent: String(change) } : null;
}

async function runNotificationAnalytics(pool, settings, now) {
  if (settings.revenueAlertsEnabled) {
    const bounds = periodWindows(now, settings.storeTimezone).comparison;
    if (bounds) {
      const [start, split, end] = bounds;
      const rows = await aggregate(pool, settings.storeCurrency, start, end, split);
      const change = revenueChange(rows, settings.analyticsMinimumPaidOrders, settings.revenueDeclinePercent);
      if (change) {
        const drop = change.id === "analytics.revenue_drop";
        await createDashboardNotification(pool, {
          eventType: change.id, title: drop ? "Recorded sales declined" : "Recorded sales grew",
          message: `Recorded ${settings.storeCurrency} sales after recorded refunds ${drop ? "fell" : "rose"} by ${change.percent}% across two complete seven-day periods. The totals include tax and shipping.`,
          path: "/dashboard/Overview",
          eventKey: `${change.id}:${settings.storeCurrency}:${end.toISOString()}`,
        });
      }
    }
  }

  const { recordset } = await pool.request().query(`
    SELECT u.UserID, p.SettingsJson FROM dbo.DashboardNotificationPreferences p
    JOIN dbo.User_tbl u ON u.UserID = p.UserId
    WHERE LOWER(LTRIM(RTRIM(u.Role))) = N'owner'
      AND (JSON_VALUE(p.SettingsJson, '$.dailySummary') = 'true'
        OR JSON_VALUE(p.SettingsJson, '$.weeklySummary') = 'true'
        OR JSON_VALUE(p.SettingsJson, '$.monthlySummary') = 'true');
  `);
  const summaries = new Map();
  for (const owner of recordset) {
    const prefs = preferencesFromRow(owner);
    const windows = periodWindows(now, prefs.timezone);
    for (const period of ["daily", "weekly", "monthly"]) {
      const bounds = windows[period];
      if (!prefs[`${period}Summary`] || !bounds) continue;
      const [start, end] = bounds;
      const key = `${period}:${start.toISOString()}:${end.toISOString()}`;
      if (!summaries.has(key)) {
        const [summary] = await aggregate(pool, settings.storeCurrency, start, end);
        summaries.set(key, summary);
      }
      const summary = summaries.get(key);
      if (!summary) continue;
      await createDashboardNotification(pool, {
        eventType: `analytics.${period}_summary`,
        title: `${period[0].toUpperCase()}${period.slice(1)} store summary`,
        message: `${summary.PaidCount} paid orders and ${settings.storeCurrency} ${summary.Sales} in recorded sales after refunds for the completed period in ${prefs.timezone}. The total includes tax and shipping.`,
        path: "/dashboard/Overview", targetUserId: owner.UserID,
        eventKey: `digest:${owner.UserID}:${key}`, suppressPush: true,
      });
    }
  }
}

module.exports = { periodWindows, revenueChange, runNotificationAnalytics };
