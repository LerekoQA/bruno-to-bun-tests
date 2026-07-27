import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { orgs } from "@/db/schemas/orgs";
import { sensors } from "@/db/schemas/sensors";
import { sites } from "@/db/schemas/sites";
import { jobCard } from "@/db/schemas/timescale/jobCard";
import { tideoResult } from "@/db/schemas/timescale/tideoResult";
import { userActivity } from "@/db/schemas/timescale/userActivity";
import { timescale } from "@/db/timescale";
import { ActionType } from "@/models/elastic/userActivity";
import type { ExclusionZone } from "@/models/sensorExclusionZones";
import { getAlertImageUrlByKey } from "@/s3";
import {
  type JobCard,
  JobCardPriority,
  JobCardStatus,
  LocationLevel,
  RejectReasonSchema,
  ZoneCategory,
  ZoneSchema,
  ZoneType,
} from "@/sceneiq/models/jobCardList";
import { extractSensorSop } from "@/util/sop";
import { uuidv7ToMs } from "@/util/uuidv7";

import { decodeExclusionZones } from "../sensors";
import { getSiteMetaBySiteIds } from "../sites";

const REFERENCE_FRAME = 512;

const cardStatus = z.enum(JobCardStatus).catch(JobCardStatus.Active);

// A pause auto-expires once its unpauseAt has passed - display-only, no write-back to
// job_card.status: this just re-buckets the card as active for the next GET, same as the
// FE's own status-driven sidebar sections (Active/Paused/Done).
function resolveStatus(rawStatus: string, unpauseAt: Date | null): JobCardStatus {
  const status = cardStatus.parse(rawStatus);
  if (status === JobCardStatus.Paused && unpauseAt != null && unpauseAt.getTime() <= Date.now()) {
    return JobCardStatus.Active;
  }
  return status;
}

const PolygonsSchema = z
  .object({
    polygons: z.array(z.object({ vertices: z.array(z.object({ x: z.number().catch(0), y: z.number().catch(0) })).catch([]) })).catch([]),
  })
  .catch({ polygons: [] });

const AppliedZonesSchema = z.array(ZoneSchema).catch([]);

const ActivityDetailSchema = z.object({
  jobCardId: z.string(),
  action: z.string(),
  note: z.string().nullish(),
  rejectReasons: z.array(RejectReasonSchema).nullish(),
});

const PRIORITY_BY_LEVEL: Record<number, JobCardPriority> = { 1: JobCardPriority.High, 2: JobCardPriority.Medium, 3: JobCardPriority.Low };

function derivePriority(severity: number, confidence: number): JobCardPriority | null {
  return PRIORITY_BY_LEVEL[(severity + confidence) / 2] ?? null;
}

function parseTupleListPx(value: unknown): { x: number; y: number }[] {
  if (typeof value !== "string") {
    return [];
  }
  return [...value.matchAll(/\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]) }));
}

function alertZones(
  advancedAlertZones: unknown,
  targetWidth: number,
  targetHeight: number,
): { name: string; nodes: { x: number; y: number }[] }[] {
  if (advancedAlertZones == null || typeof advancedAlertZones !== "object") {
    return [];
  }
  const zones = advancedAlertZones as Record<string, unknown>;
  const fullImage = parseTupleListPx(zones.full_image);
  const sourceWidth = Math.max(1, fullImage.length ? Math.max(...fullImage.map(n => n.x)) + 1 : targetWidth);
  const sourceHeight = Math.max(1, fullImage.length ? Math.max(...fullImage.map(n => n.y)) + 1 : targetHeight);
  return Object.entries(zones)
    .filter(([name]) => name !== "full_image")
    .map(([name, value]) => ({
      name,
      nodes: parseTupleListPx(value).map(n => ({
        x: Math.round((n.x * targetWidth) / sourceWidth),
        y: Math.round((n.y * targetHeight) / sourceHeight),
      })),
    }))
    .filter(zone => zone.nodes.length > 0);
}

function sceneImageUrl(s3Key: string | null, s3Bucket: string | null): string | null {
  return s3Key && s3Bucket ? getAlertImageUrlByKey(s3Key, s3Bucket) : null;
}

// Full display card for a single id plus the S3 coordinates needed to embed the
// scene image (PDF export).
export async function getJobCardById(
  id: string,
): Promise<{ card: JobCard; orgId: number; s3Key: string | null; s3Bucket: string | null } | null> {
  const [row] = await timescale
    .select({ orgId: jobCard.orgId, s3Key: jobCard.s3Key, s3Bucket: jobCard.s3Bucket })
    .from(jobCard)
    .where(eq(jobCard.id, id))
    .limit(1);
  if (!row) {
    return null;
  }
  const card = (await listJobCards(row.orgId)).find(c => c.id === id);
  if (!card) {
    return null;
  }
  return { card, orgId: row.orgId, s3Key: row.s3Key, s3Bucket: row.s3Bucket };
}

// Only the fields the action write path needs, not listJobCards' full display shape.
export async function getJobCardForAction(id: string) {
  const [card] = await timescale.select().from(jobCard).where(eq(jobCard.id, id)).limit(1);
  if (!card) {
    return null;
  }

  const [result] = await timescale.select().from(tideoResult).where(eq(tideoResult.id, card.resultId)).limit(1);
  const polygons: ExclusionZone[] = PolygonsSchema.parse(result?.payload ?? {})
    .polygons.map(polygon => ({ points: polygon.vertices }))
    .filter(zone => zone.points.length >= 3);

  return { id: card.id, entityId: card.entityId, orgId: card.orgId, type: card.type, polygons };
}

// job_card is a pipeline-owned Timescale hypertable, but the team has confirmed operator
// status writes are safe here (same update-by-id shape as setAlertAuraCallout in alert.ts;
// unlike that function, job_card has no last-updated column to bump). unpauseAt/notes default
// to null so apply/reject clear any stale pause date or note left over from a prior action.
export async function updateJobCardStatus(
  id: string,
  status: JobCardStatus,
  unpauseAt: Date | null = null,
  notes: string | null = null,
  applied: JobCard["zones"] | null = null,
): Promise<boolean> {
  const updated = await timescale
    .update(jobCard)
    .set({ status, unpauseAt, notes, applied })
    .where(eq(jobCard.id, id))
    .returning({ id: jobCard.id });
  return updated.length > 0;
}

export async function listJobCards(orgId?: number): Promise<JobCard[]> {
  const cards = await timescale
    .select()
    .from(jobCard)
    .where(orgId != null ? eq(jobCard.orgId, orgId) : undefined)
    .orderBy(desc(jobCard.id));
  if (cards.length === 0) {
    return [];
  }

  const resultRows = await timescale
    .select()
    .from(tideoResult)
    .where(inArray(tideoResult.id, [...new Set(cards.map(c => c.resultId))]));
  const resultById = new Map(resultRows.map(r => [r.id, r]));

  const entityIds = [...new Set(cards.map(c => c.entityId))];
  const sensorRows = await db
    .select({
      id: sensors.id,
      entityId: sensors.entityId,
      sensorIdStr: sensors.sensorIdStr,
      humanName: sensors.humanName,
      siteId: sensors.siteId,
      advancedAlertZones: sensors.advancedAlertZones,
      config: sensors.config,
    })
    .from(sensors)
    .where(inArray(sensors.entityId, entityIds));
  const sensorByEntity = new Map(sensorRows.map(s => [s.entityId, s]));

  const siteIds = [...new Set(sensorRows.map(s => s.siteId).filter((v): v is number => v != null))];
  const siteRows = siteIds.length ? await db.select({ id: sites.id, name: sites.name }).from(sites).where(inArray(sites.id, siteIds)) : [];
  const siteById = new Map(siteRows.map(s => [s.id, s]));

  const siteMetaRows = await getSiteMetaBySiteIds(siteIds);
  const siteMetaById = new Map(siteMetaRows.map(s => [s.siteId, s.meta as Record<string, unknown>]));

  const orgIds = [...new Set(cards.map(c => c.orgId))];
  const orgRows = orgIds.length ? await db.select({ id: orgs.id, name: orgs.name }).from(orgs).where(inArray(orgs.id, orgIds)) : [];
  const orgById = new Map(orgRows.map(o => [o.id, o]));

  // Real operator history (apply/pause/reject), on top of the synthetic "created" entry below.
  // Scoped to orgId (indexed) when given, since activityDetail.jobCardId isn't itself indexed.
  const activityRows = await timescale
    .select()
    .from(userActivity)
    .where(
      orgId != null
        ? and(eq(userActivity.actionType, ActionType.SceneiqJobCardAction), eq(userActivity.orgId, orgId))
        : eq(userActivity.actionType, ActionType.SceneiqJobCardAction),
    )
    .orderBy(userActivity.lastUpdated);
  const activityByCardId = new Map<string, JobCard["auditTrail"]>();
  for (const row of activityRows) {
    const parsed = ActivityDetailSchema.safeParse(row.activityDetail);
    if (!parsed.success) {
      continue;
    }
    const detail = parsed.data;
    const entries = activityByCardId.get(detail.jobCardId) ?? [];
    entries.push({
      timestamp: (row.lastUpdated ?? new Date()).toISOString(),
      actor: { name: row.byUsername ?? "Unknown", email: null },
      action: detail.action,
      note: detail.note ?? null,
      reasons: detail.rejectReasons ?? null,
    });
    activityByCardId.set(detail.jobCardId, entries);
  }

  const items: JobCard[] = [];
  for (const card of cards) {
    const sensor = sensorByEntity.get(card.entityId);
    const site = sensor?.siteId != null ? siteById.get(sensor.siteId) : undefined;
    const org = orgById.get(card.orgId);
    const result = resultById.get(card.resultId);
    const subtype = card.type.split(/[_-]/)[0] ?? card.type;
    const exclusionLabel = `${subtype.charAt(0).toUpperCase()}${subtype.slice(1)} exclusion`;
    const imageWidth = card.imageWidth ?? REFERENCE_FRAME;
    const imageHeight = card.imageHeight ?? REFERENCE_FRAME;
    // Unlike isHealthCard, must hold even before the payload has loaded.
    const isHealthCardType = card.type === "camera_health";
    const isHealthCard = isHealthCardType && result?.payload != null;
    // Description is always the job_card's own human-written text. Health cards additionally carry
    // the raw model output (tideo_result.payload, e.g. {predictions:[{label,probability}]}) as
    // `graph` for FE-side charting.
    const description = card.description;
    const graph = isHealthCard ? JSON.stringify(result.payload) : null;
    const resolvedStatus = resolveStatus(card.status, card.unpauseAt);
    // Terminal statuses are audit records - no longer editable.
    const isTerminalStatus =
      resolvedStatus === JobCardStatus.Done || resolvedStatus === JobCardStatus.Rejected || resolvedStatus === JobCardStatus.Replaced;

    // Health cards have no zones.
    let zones: JobCard["zones"] = [];
    if (!isHealthCardType) {
      if (resolvedStatus === JobCardStatus.Done) {
        // Suggestion is stale once done; existing_exclusion may belong to a later card.
        zones = AppliedZonesSchema.parse(card.applied ?? []);
      } else {
        zones = PolygonsSchema.parse(result?.payload ?? {})
          .polygons.map((polygon, index) => ({
            id: `excl-${index}`,
            zoneType: ZoneType.Exclude,
            category: ZoneCategory.Exclusion,
            label: `${exclusionLabel} ${index + 1}`,
            polygonNodes: polygon.vertices,
          }))
          .filter(zone => zone.polygonNodes.length > 0);
        // Sensor's currently-configured exclusion zones, regardless of which (if any) job card
        // proposed them - shown alongside the AI's suggestion so the operator has full context.
        decodeExclusionZones(sensor?.config).forEach((zone, index) => {
          zones.push({
            id: `existing-${index}`,
            zoneType: ZoneType.Exclude,
            category: ZoneCategory.ExistingExclusion,
            label: `Existing exclusion ${index + 1}`,
            polygonNodes: zone.points,
          });
        });
      }
      for (const zone of alertZones(sensor?.advancedAlertZones, imageWidth, imageHeight)) {
        zones.push({
          id: `alert-${zone.name}`,
          zoneType: ZoneType.Include,
          category: ZoneCategory.Alert,
          label: zone.name,
          polygonNodes: zone.nodes,
        });
      }
    }

    const location: JobCard["location"] = [];
    if (org) {
      location.push({ id: String(org.id), label: org.name, level: LocationLevel.Org });
    }
    if (site) {
      location.push({ id: String(site.id), label: site.name, level: LocationLevel.Site });
    }
    if (sensor?.humanName) {
      location.push({ id: String(sensor.id), label: sensor.humanName, level: LocationLevel.Sensor });
    }

    const sopList =
      sensor?.siteId != null && sensor.sensorIdStr ? extractSensorSop(siteMetaById.get(sensor.siteId) ?? {}, sensor.sensorIdStr) : [];

    const createdAt = new Date(uuidv7ToMs(card.id)).toISOString();
    items.push({
      id: card.id,
      siteId: site ? String(site.id) : null,
      sensorId: sensor?.sensorIdStr ?? null,
      title: null,
      cardType: card.type,
      status: resolvedStatus,
      priority: derivePriority(card.severity, card.confidence),
      createdAt,
      location,
      sop: sopList.length > 0 ? sopList.join("\n") : null,
      description,
      graph,
      imageUrl: sceneImageUrl(card.s3Key, card.s3Bucket),
      imageWidth,
      imageHeight,
      editable: !isHealthCardType && !isTerminalStatus,
      zones,
      auditTrail: [
        {
          timestamp: createdAt,
          actor: { name: "SceneIQ", email: null },
          action: "created",
          note: `Job card raised from scan (confidence: ${card.confidence})`,
        },
        ...(activityByCardId.get(card.id) ?? []),
      ],
    });
  }

  return items;
}
