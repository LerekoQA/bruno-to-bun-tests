import type { estypes } from "@elastic/elasticsearch";
import { z } from "zod";
import { setAlertAuraCallout, setAlertSuppressionAtomic } from "../db/queries/timescale/alert";
import { setImproveAccuracyFlag } from "../db/queries/timescale/eventFlags";
import { appendAlertReviewLog, insertReviews, type ReviewLogEntry as TimescaleReviewLogEntry } from "../db/queries/timescale/eventReview";
import { FlaggableType } from "../db/schemas/timescale/eventFlags";
import type { ModelId } from "../models/common/modelId";
import { type Alert, AlertSchema, type AlertType, VmsAlertListItemSchema } from "../models/elastic/alert";
import { ReviewStatus } from "../models/elastic/event";
import { convertCase } from "../util/cases";
import type { EventListBaseFilters } from "../util/events";
import { logger as baseLogger } from "../util/logger";
import { isUuidV7 } from "../util/uuidv7";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";
import { buildCommonFilters, type OffsetCursor, searchCollapsedByTrackId } from "./queries";
import { mapElasticHits } from "./util";

const logger = baseLogger.child({ label: "ELASTIC-ALERT" });

// Legacy alert docs may lack `track_id`; fall back to the ES `_id` so every
// alert has a stable id for cursoring and Timescale dual-writes. Exported
// so consumers downstream of `mapElasticHits` / `pushAlerts` (e.g.
// `streamReader`) can apply the same safety net.
export function withAlertTrackIdFallback<T extends Record<string, unknown>>(hit: T): T {
  if (!hit.trackId && hit.id) {
    return { ...hit, trackId: hit.id };
  }
  return hit;
}

function parseAlertHits(hits: Record<string, unknown>[]): z.infer<typeof VmsAlertListItemSchema>[] {
  const alerts: z.infer<typeof VmsAlertListItemSchema>[] = [];
  for (const hit of hits) {
    const result = VmsAlertListItemSchema.safeParse(withAlertTrackIdFallback(hit));
    if (result.success) {
      alerts.push(result.data);
    } else {
      logger.warn("Skipping invalid alert hit:", result.error.issues);
    }
  }
  return alerts;
}

export type AlertPaginationCursor = { created: number; trackId: string };

export interface AlertSearchFilter {
  siteIds?: ModelId[];
  sensorIds?: ModelId[];
  statuses?: string[];
  startTime?: number;
  endTime?: number;
}

export async function searchAlerts(
  orgIds: ModelId[],
  filter: AlertSearchFilter,
  pagination: { cursor?: AlertPaginationCursor; limit: number },
): Promise<{
  alerts: z.infer<typeof VmsAlertListItemSchema>[];
  totalAlerts: number;
  timeTakenMs: number;
  nextCursor: AlertPaginationCursor | undefined;
}> {
  const conditions: estypes.QueryDslQueryContainer[] = [];

  if (orgIds.length) {
    conditions.push({ terms: { org_tree: orgIds } });
  }

  if (filter.siteIds?.length) {
    conditions.push({ terms: { site_id: filter.siteIds } });
  }
  if (filter.sensorIds?.length) {
    conditions.push({ terms: { sensor_id: filter.sensorIds } });
  }
  if (filter.statuses?.length) {
    conditions.push({ terms: { review_status: filter.statuses } });
  }

  if (filter.startTime || filter.endTime) {
    const range: { gte?: number; lte?: number } = {};
    if (filter.startTime) {
      range.gte = filter.startTime;
    }
    if (filter.endTime) {
      range.lte = filter.endTime;
    }
    conditions.push({ range: { created: range } });
  }

  const res = await elasticClient.search({
    index: process.env.DA_ALERTS_ALIAS,
    query: conditions.length ? { bool: { must: conditions } } : { match_all: {} },
    search_after: pagination.cursor ? [pagination.cursor.created, pagination.cursor.trackId] : undefined,
    sort: [{ created: "desc" }, { track_id: "asc" }],
    size: pagination.limit + 1,
    _source: getSchemaKeys(VmsAlertListItemSchema, true),
  });

  let nextCursor: AlertPaginationCursor | undefined;
  if (res.hits.hits.length > pagination.limit) {
    res.hits.hits.pop();
  }

  const alerts = parseAlertHits(mapElasticHits(res.hits.hits));
  const totalAlerts = typeof res.hits.total === "number" ? res.hits.total : (res.hits.total?.value ?? alerts.length);

  if (res.hits.hits.length === pagination.limit) {
    const lastAlert = alerts[alerts.length - 1];
    if (lastAlert) {
      nextCursor = { created: lastAlert.created, trackId: lastAlert.trackId };
    }
  }

  return { alerts, totalAlerts, nextCursor, timeTakenMs: res.took };
}

export async function searchAlertTrackIds(
  orgId: ModelId,
  filter: EventListBaseFilters & { suppressFlag?: boolean; alertType?: AlertType; improveAccuracyFlag?: boolean },
  pagination: { cursor?: OffsetCursor; limit: number },
): Promise<{ trackIds: string[]; totalEvents: number; nextCursor: OffsetCursor | undefined; timeTakenMs: number }> {
  const { alertConfigTypes, ...restFilter } = filter;
  const must = buildCommonFilters(orgId, restFilter);
  const mustNot: estypes.QueryDslQueryContainer[] = [];

  // silenced = `suppress_flag` is `true`, unsilenced = suppress_flag is false or missing
  if (filter.suppressFlag === true) {
    must.push({ term: { suppress_flag: true } });
  } else if (filter.suppressFlag === false) {
    mustNot.push({ term: { suppress_flag: true } });
  }

  if (filter.alertType) {
    must.push({ term: { alert_type: filter.alertType } });
  }

  if (filter.improveAccuracyFlag !== undefined) {
    must.push({ term: { improve_accuracy_flag: filter.improveAccuracyFlag } });
  }

  if (alertConfigTypes?.length) {
    must.push({
      bool: {
        should: alertConfigTypes.map(type => ({ match: { alert_config_type: type } })),
        minimum_should_match: 1,
      },
    });
  }

  return searchCollapsedByTrackId(process.env.DA_ALERTS_ALIAS, { bool: { must, must_not: mustNot } }, pagination);
}

export async function getAlertById(id: string) {
  const res = await elasticClient.search({
    index: process.env.DA_ALERTS_ALIAS,
    query: { term: { _id: id } },
    size: 1,
    _source: getSchemaKeys(AlertSchema, true),
  });

  const alerts = z.array(AlertSchema).parse(mapElasticHits(res.hits.hits).map(withAlertTrackIdFallback));
  return alerts?.[0];
}

export async function getAlertsByIds(ids: string[]): Promise<Alert[]> {
  if (ids.length === 0) {
    return [];
  }
  const res = await elasticClient.search({
    index: process.env.DA_ALERTS_ALIAS,
    query: { ids: { values: ids } },
    size: ids.length,
    _source: getSchemaKeys(AlertSchema, true),
  });

  return z.array(AlertSchema).parse(mapElasticHits(res.hits.hits));
}

// Backing ES index per alert id, from hit metadata only — no _source fetch.
export async function getAlertIndexesByIds(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map();
  }
  const res = await elasticClient.search({
    index: process.env.DA_ALERTS_ALIAS,
    query: { ids: { values: ids } },
    size: ids.length,
    _source: false,
  });
  return new Map(res.hits.hits.map(h => [h._id as string, h._index]));
}

export async function fetchAlertsSince(since: Date): Promise<z.infer<typeof VmsAlertListItemSchema>[]> {
  const res = await elasticClient.search({
    index: process.env.DA_ALERTS_ALIAS,
    query: { range: { created: { gte: since.getTime() } } },
    sort: [{ created: "asc" }],
    size: 1000, // TODO: We need to work out what happens if we get into the realm of generating > 1000 alerts/second. We'd need to paginate the results if it is too large.
    _source: getSchemaKeys(VmsAlertListItemSchema, true),
  });

  return parseAlertHits(mapElasticHits(res.hits.hits));
}

export async function updateAlertAuraCallout(
  docId: string,
  index: string,
  fields: { auraCalloutTag?: string; auraCalloutStatus?: string },
  log?: { username: string; userId?: ModelId; content: string },
  // The route's read-after-write needs the default wait_for; the poller passes false (no reader waits).
  opts?: { refresh?: boolean },
) {
  const doc: Record<string, unknown> = {};
  if (fields.auraCalloutTag !== undefined) {
    doc.auraCalloutTag = fields.auraCalloutTag;
  }
  if (fields.auraCalloutStatus !== undefined) {
    doc.auraCalloutStatus = fields.auraCalloutStatus;
  }
  const refresh = opts?.refresh ?? "wait_for";
  // One entry object shared by the ES and Timescale writes so the dual-write stays identical.
  const entry = log
    ? {
        entryType: "aura",
        content: log.content,
        created: new Date().toISOString(),
        logUserId: log.userId ?? null,
        logUsername: log.username,
      }
    : undefined;

  // Timescale first, and let a failure throw: the poller detects changes against the Timescale status,
  // so writing the non-idempotent ES log append first would re-append the same entry on every retry
  // cycle while Timescale is down. An ES failure after the TS write is the smaller loss (no retry loop).
  if (isUuidV7(docId)) {
    await Promise.all([
      setAlertAuraCallout({ alertId: docId, ...fields }),
      ...(entry ? [appendAlertReviewLog({ alertId: docId, entry })] : []),
    ]);
  } else {
    logger.warn("Skipping Timescale dual-write: alert id is not a UUIDv7", { alertId: docId });
  }

  if (entry) {
    await elasticClient.update({
      index,
      id: docId,
      refresh,
      script: {
        lang: "painless",
        source:
          "if (ctx._source.review_logs == null) { ctx._source.review_logs = []; } " +
          "ctx._source.review_logs.add(params.entry); " +
          "for (entry in params.doc.entrySet()) { ctx._source[entry.getKey()] = entry.getValue(); }",
        params: { entry: convertCase(entry, false), doc: convertCase(doc, false) as Record<string, unknown> },
      },
    });
  } else {
    await elasticClient.update({ index, id: docId, refresh, doc: convertCase(doc, false) });
  }
}

export async function updateAlertImproveAccuracyFlag(
  alert: Alert,
  improveAccuracyFlag: boolean,
  userId: number,
  username: string,
  reasonForFlag?: string,
) {
  const flaggedAt = new Date();
  await elasticClient.update({
    index: alert.index,
    id: alert.id,
    refresh: "wait_for",
    doc: convertCase(
      {
        improveAccuracyFlag,
        improveAccuracyUserId: userId,
        improveAccuracyUsername: username,
        improveAccuracyTimestamp: flaggedAt.toISOString(),
        ...(reasonForFlag !== undefined && { reasonForFlag }),
      },
      false,
    ),
  });

  // Dual-write to timescale; ES is authoritative during cutover.
  if (!isUuidV7(alert.id)) {
    logger.warn("Skipping Timescale dual-write: alert.id is not a UUIDv7", { alertId: alert.id, trackId: alert.trackId });
    return;
  }
  try {
    await setImproveAccuracyFlag({
      flaggableType: FlaggableType.Alert,
      flaggableId: alert.id,
      flagged: improveAccuracyFlag,
      reason: reasonForFlag,
      userId,
      username,
      flaggedAt,
    });
  } catch (err) {
    logger.error("Timescale dual-write failed (improve-accuracy flag)", err);
  }
}

export async function updateAlertStatus(alert: Alert, status: string, userId: ModelId, username: string, note?: string) {
  const reviewTimestamp = new Date();
  const now = reviewTimestamp.toISOString();
  const logEntry: TimescaleReviewLogEntry = {
    entryType: "status_change",
    content: note,
    created: now,
    logUserId: userId,
    logUsername: username,
    reviewStatus: status,
  };
  const reviewLogs = [...(alert.reviewLogs ?? []), logEntry];

  await elasticClient.update({
    index: alert.index,
    id: alert.id,
    refresh: "wait_for",
    doc: convertCase(
      {
        reviewStatus: status,
        reviewUserId: userId,
        reviewUsername: username,
        lastUpdated: now,
        reviewLogs,
      },
      false,
    ),
  });

  // Dual-write to timescale; ES is authoritative during cutover.
  if (!isUuidV7(alert.id)) {
    logger.warn("Skipping Timescale dual-write: alert.id is not a UUIDv7", { alertId: alert.id, trackId: alert.trackId });
    return;
  }
  try {
    await insertReviews({
      reviews: [{ alertId: alert.id, orgId: alert.orgId, siteId: alert.siteId, sensorId: alert.sensorId, reviewLogs }],
      reviewStatus: status,
      reviewUserId: userId,
      reviewUsername: username,
      reviewTimestamp,
    });
  } catch (err) {
    logger.error("Timescale dual-write failed (review)", err);
  }
}

// Minimal slice the bulk review path needs; a full Alert satisfies it.
export const ReviewableAlertSchema = AlertSchema.pick({
  id: true,
  index: true,
  orgId: true,
  siteId: true,
  sensorId: true,
  reviewLogs: true,
});
export type ReviewableAlert = z.infer<typeof ReviewableAlertSchema>;

/**
 * Update review status for many alerts in a single ES _bulk roundtrip.
 *
 * Uses a Painless script so `review_logs` is appended server-side — this
 * avoids the read-modify-write race in `updateAlertStatus` where concurrent
 * writes can lose log entries.
 */
export async function bulkUpdateAlertsStatus(
  alerts: ReviewableAlert[],
  status: string,
  userId: ModelId,
  username: string,
  note: string,
): Promise<{ succeeded: number; failed: number; failedIds: string[] }> {
  if (alerts.length === 0) {
    return { succeeded: 0, failed: 0, failedIds: [] };
  }

  const reviewTimestamp = new Date();
  const now = reviewTimestamp.toISOString();
  // Persist escalate_all as "escalated" (see ReviewStatus); the raw action is kept only in the log.
  const persistedStatus = status === ReviewStatus.EscalateAll ? ReviewStatus.Escalated : status;
  const logEntry = convertCase(
    {
      entryType: "status_change",
      content: note,
      created: now,
      logUserId: userId,
      logUsername: username,
      reviewStatus: status,
    },
    false,
  );

  const operations = alerts.flatMap(alert => [
    { update: { _index: alert.index, _id: alert.id } },
    {
      script: {
        lang: "painless",
        source:
          "if (ctx._source.review_logs == null) { ctx._source.review_logs = []; } " +
          "ctx._source.review_logs.add(params.entry); " +
          "ctx._source.review_status = params.status; " +
          "ctx._source.review_user_id = params.userId; " +
          "ctx._source.review_username = params.username; " +
          "ctx._source.last_updated = params.now;",
        params: { entry: logEntry, status: persistedStatus, userId, username, now },
      },
    },
  ]);

  const res = await elasticClient.bulk({ operations, refresh: "wait_for" });

  let succeeded = 0;
  const failedIds: string[] = [];
  for (const item of res.items) {
    const op = item.update;
    if (op?.error) {
      failedIds.push(op._id ?? "");
    } else {
      succeeded++;
    }
  }

  // Dual-write ES-succeeded alerts with UUIDv7 ids to Timescale; best-effort, ES is authoritative.
  const failedSet = new Set(failedIds);
  const tsLogEntry: TimescaleReviewLogEntry = {
    entryType: "status_change",
    content: note,
    created: now,
    logUserId: userId,
    logUsername: username,
    reviewStatus: status,
  };
  const reviews = alerts
    .filter(alert => isUuidV7(alert.id) && !failedSet.has(alert.id))
    .map(alert => ({
      alertId: alert.id,
      orgId: alert.orgId,
      siteId: alert.siteId,
      sensorId: alert.sensorId,
      reviewLogs: [...(alert.reviewLogs ?? []), tsLogEntry],
    }));
  try {
    await insertReviews({ reviews, reviewStatus: persistedStatus, reviewUserId: userId, reviewUsername: username, reviewTimestamp });
  } catch (err) {
    logger.error("Timescale dual-write failed (bulk review)", err);
  }

  return { succeeded, failed: failedIds.length, failedIds };
}

const AUTO_ESCALATE_PAGE_SIZE = 500;
const AUTO_ESCALATE_MAX_PAGES = 100;
const REVIEWABLE_ALERT_SOURCE_FIELDS = getSchemaKeys(ReviewableAlertSchema, true);

// Paged: each bulk pass uses refresh "wait_for", so the next search excludes just-escalated docs — no cursor needed.
export async function escalateUnreviewedSiteAlerts(
  siteId: ModelId,
  windowSeconds: number,
  userId: ModelId,
  username: string,
  note: string,
): Promise<{ escalated: number; failed: number }> {
  const createdAfter = Date.now() - windowSeconds * 1000;
  let escalated = 0;
  const failedIds = new Set<string>();

  let page = 0;
  for (; page < AUTO_ESCALATE_MAX_PAGES; page++) {
    const res = await elasticClient.search({
      index: process.env.DA_ALERTS_ALIAS,
      query: {
        bool: {
          must: [
            { term: { site_id: siteId } },
            { term: { review_status: ReviewStatus.Unreviewed } },
            { range: { created: { gte: createdAfter } } },
          ],
          ...(failedIds.size > 0 && { must_not: [{ ids: { values: [...failedIds] } }] }),
        },
      },
      sort: [{ created: "asc" }],
      size: AUTO_ESCALATE_PAGE_SIZE,
      _source: REVIEWABLE_ALERT_SOURCE_FIELDS,
    });

    const alerts: ReviewableAlert[] = [];
    for (const hit of mapElasticHits(res.hits.hits)) {
      const parsed = ReviewableAlertSchema.safeParse(hit);
      if (parsed.success) {
        alerts.push(parsed.data);
      } else {
        if (typeof hit.id === "string") {
          failedIds.add(hit.id);
        }
        logger.warn("Skipping unparseable alert during auto-escalate:", parsed.error.issues);
      }
    }
    if (res.hits.hits.length === 0) {
      break;
    }

    // alerts can be empty while hits are not (whole page unparseable); keep paging — those ids are excluded via must_not
    if (alerts.length > 0) {
      const result = await bulkUpdateAlertsStatus(alerts, ReviewStatus.EscalateAll, userId, username, note);
      escalated += result.succeeded;
      for (const id of result.failedIds) {
        failedIds.add(id);
      }

      if (result.succeeded === 0) {
        break;
      }
    }
    if (res.hits.hits.length < AUTO_ESCALATE_PAGE_SIZE) {
      break;
    }
  }

  if (page === AUTO_ESCALATE_MAX_PAGES) {
    logger.warn(
      `auto-escalate hit the ${AUTO_ESCALATE_MAX_PAGES}-page cap for site ${siteId}; remaining unreviewed alerts were not escalated`,
    );
  }

  return { escalated, failed: failedIds.size };
}

export async function updateAlertSuppressFlag(
  alert: Alert,
  suppressFlag: boolean,
  userId: number,
  username: string,
  reasonForFlag?: string,
) {
  const flaggedAt = new Date();
  await elasticClient.update({
    index: alert.index,
    id: alert.id,
    refresh: "wait_for",
    doc: convertCase(
      {
        suppressFlag,
        ...(reasonForFlag !== undefined && { reasonForFlag }),
        ...(suppressFlag && {
          improveAccuracyFlag: true,
          improveAccuracyUserId: userId,
          improveAccuracyUsername: username,
          improveAccuracyTimestamp: flaggedAt.toISOString(),
        }),
      },
      false,
    ),
  });

  // Silencing also raises the improve-accuracy flag (matches ES behaviour);
  // unsilencing does not clear it. Wrapped in a transaction so the suppress
  // column and the event_flags row can't diverge.
  if (!isUuidV7(alert.id)) {
    logger.warn("Skipping Timescale dual-write: alert.id is not a UUIDv7", { alertId: alert.id, trackId: alert.trackId });
    return;
  }
  try {
    await setAlertSuppressionAtomic({
      alertId: alert.id,
      suppressFlag,
      reason: reasonForFlag,
      userId,
      username,
      flaggedAt,
    });
  } catch (err) {
    logger.error("Timescale dual-write failed (suppress flag)", err);
  }
}
