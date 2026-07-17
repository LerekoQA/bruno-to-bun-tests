import { sql } from "drizzle-orm";

import { alertEndPoints } from "../schemas/alertEndPoints";
import { sensors } from "../schemas/sensors";
import { sites } from "../schemas/sites";

// Site is considered muted only when every sensor is muted into the future. In
// that case we expose the earliest expiry so the UI flips back to "unmuted"
// without a manual refresh once the window passes.
//
// These are functions (not top-level constants) to defer evaluation of the
// `sql` template — `schemas/sites.ts` imports from this file, so accessing
// `sites` at module load time hits a TDZ error.
//
// `.mapWith(sensors.muteUntil)` routes the raw `timestamptz` text through the
// column's `PgTimestamp` decoder so the value lands as a Date, matching every
// other timestamp field and JSON-serializing to ISO 8601.
export const siteMuteUntilExpr = () =>
  sql<Date | null>`(
  SELECT CASE
    WHEN COUNT(*) > 0
      AND COUNT(*) FILTER (WHERE ${sensors.muteUntil} > NOW()) = COUNT(*)
    THEN MIN(${sensors.muteUntil})
    ELSE NULL
  END
  FROM ${sensors}
  WHERE ${sensors.siteId} = ${sites.id}
)`.mapWith(sensors.muteUntil);

// Email export recipients are stored on the enabled "web" alert end-point row.
// We expose the recipients list (or null) so the UI can disable + tooltip when
// none configured.
export const siteEmailExportRecipientsExpr = () => sql<string[] | null>`(
  SELECT ${alertEndPoints.meta}#>'{email_export,recipients}'
  FROM ${alertEndPoints}
  WHERE ${alertEndPoints.siteId} = ${sites.id}
    AND ${alertEndPoints.endPointType} = 'web'
    AND ${alertEndPoints.enabled} = true
  LIMIT 1
)`;

// Telegram is considered "configured" when send_to_tele=true AND both
// telegram_id and telegram_group_name are set on the web alert end-point meta.
export const siteTelegramEnabledExpr = () => sql<boolean>`(
  SELECT COALESCE(
    (${alertEndPoints.meta}#>>'{telegram,send_to_tele}')::bool
      AND (${alertEndPoints.meta}#>>'{telegram,telegram_id}') IS NOT NULL
      AND (${alertEndPoints.meta}#>>'{telegram,telegram_group_name}') IS NOT NULL,
    false
  )
  FROM ${alertEndPoints}
  WHERE ${alertEndPoints.siteId} = ${sites.id}
    AND ${alertEndPoints.endPointType} = 'web'
    AND ${alertEndPoints.enabled} = true
  LIMIT 1
)`;

// Aura is "configured" when site.meta.aura has client_id, client_secret AND
// external_ref.
export const siteAuraEnabledExpr = () => sql<boolean>`(
  (${sites.meta}#>>'{aura,client_id}') IS NOT NULL
    AND (${sites.meta}#>>'{aura,client_secret}') IS NOT NULL
    AND (${sites.meta}#>>'{aura,external_ref}') IS NOT NULL
)`;
