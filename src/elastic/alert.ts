import type { ModelId } from "../models/common/modelId";
import type { estypes } from "@elastic/elasticsearch";
import { z } from "zod";
import { type AlertType, type Alert, AlertSchema, VmsAlertListItemSchema } from "../models/elastic/alert";
import { convertCase } from "../util/cases";
import { logger as baseLogger } from "../util/logger";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";
import { mapElasticHits } from "./util";
import { buildCommonFilters, type OffsetCursor, searchCollapsedByTrackId } from "./queries";
import type { EventListBaseFilters } from "../util/events";

const logger = baseLogger.child({ label: "ELASTIC-ALERT" });

function parseAlertHits(hits: Record<string, unknown>[]): z.infer<typeof VmsAlertListItemSchema>[] {
  const alerts: z.infer<typeof VmsAlertListItemSchema>[] = [];
  for (const hit of hits) {
    const result = VmsAlertListItemSchema.safeParse(hit);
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

  const alerts = z.array(AlertSchema).parse(mapElasticHits(res.hits.hits));
  return alerts?.[0];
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

export async function updateAlertImproveAccuracyFlag(
  docId: string,
  index: string,
  improveAccuracyFlag: boolean,
  userId: number,
  username: string,
  reasonForFlag?: string,
) {
  await elasticClient.update({
    index,
    id: docId,
    refresh: "wait_for",
    doc: convertCase(
      {
        improveAccuracyFlag,
        improveAccuracyUserId: userId,
        improveAccuracyUsername: username,
        improveAccuracyTimestamp: new Date().toISOString(),
        ...(reasonForFlag !== undefined && { reasonForFlag }),
      },
      false,
    ),
  });
}

export async function updateAlertStatus(alert: Alert, status: string, userId: ModelId, username: string, note?: string) {
  const now = new Date().toISOString();
  const logEntry = {
    entryType: "status_change",
    content: note,
    created: now,
    logUserId: userId,
    logUsername: username,
    reviewStatus: status,
  };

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
        reviewLogs: [...(alert.reviewLogs ?? []), logEntry],
      },
      false,
    ),
  });
}

export async function updateAlertSuppressFlag(
  docId: string,
  index: string,
  suppressFlag: boolean,
  userId: number,
  username: string,
  reasonForFlag?: string,
) {
  await elasticClient.update({
    index,
    id: docId,
    refresh: "wait_for",
    doc: convertCase(
      {
        suppressFlag,
        ...(reasonForFlag !== undefined && { reasonForFlag }),
        ...(suppressFlag && {
          improveAccuracyFlag: true,
          improveAccuracyUserId: userId,
          improveAccuracyUsername: username,
          improveAccuracyTimestamp: new Date().toISOString(),
        }),
      },
      false,
    ),
  });
}
