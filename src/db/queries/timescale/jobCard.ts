import { desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import type { ExclusionZone } from "../../../models/sensorExclusionZones";
import { getAlertImageUrlByKey } from "../../../s3";
import { type JobCard, JobCardPriority, JobCardStatus, LocationLevel, ZoneCategory, ZoneType } from "../../../sceneiq/models/jobCardList";
import { extractSensorSop } from "../../../util/sop";
import { uuidv7ToMs } from "../../../util/uuidv7";
import { db } from "../..";
import { orgs } from "../../schemas/orgs";
import { sensors } from "../../schemas/sensors";
import { sites } from "../../schemas/sites";
import { jobCard } from "../../schemas/timescale/jobCard";
import { tideoResult } from "../../schemas/timescale/tideoResult";
import { timescale } from "../../timescale";
import { getSiteMetaBySiteIds } from "../sites";

const REFERENCE_FRAME = 512;

const cardStatus = z.enum(JobCardStatus).catch(JobCardStatus.Active);

const PolygonsSchema = z
  .object({
    polygons: z.array(z.object({ vertices: z.array(z.object({ x: z.number().catch(0), y: z.number().catch(0) })).catch([]) })).catch([]),
  })
  .catch({ polygons: [] });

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

// Only the fields the apply write path needs, not listJobCards' full display shape.
export async function getJobCardForApply(id: string) {
  const [card] = await timescale.select().from(jobCard).where(eq(jobCard.id, id)).limit(1);
  if (!card) {
    return null;
  }

  const [result] = await timescale.select().from(tideoResult).where(eq(tideoResult.id, card.resultId)).limit(1);
  const polygons: ExclusionZone[] = PolygonsSchema.parse(result?.payload ?? {})
    .polygons.map(polygon => ({ points: polygon.vertices }))
    .filter(zone => zone.points.length >= 3);

  return { id: card.id, entityId: card.entityId, orgId: card.orgId, polygons };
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
      entityId: sensors.entityId,
      sensorIdStr: sensors.sensorIdStr,
      humanName: sensors.humanName,
      siteId: sensors.siteId,
      advancedAlertZones: sensors.advancedAlertZones,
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

    const zones: JobCard["zones"] = PolygonsSchema.parse(result?.payload ?? {})
      .polygons.map((polygon, index) => ({
        id: `excl-${index}`,
        zoneType: ZoneType.Exclude,
        category: ZoneCategory.Exclusion,
        label: `${exclusionLabel} ${index + 1}`,
        polygonNodes: polygon.vertices,
      }))
      .filter(zone => zone.polygonNodes.length > 0);
    for (const zone of alertZones(sensor?.advancedAlertZones, imageWidth, imageHeight)) {
      zones.push({
        id: `alert-${zone.name}`,
        zoneType: ZoneType.Include,
        category: ZoneCategory.Alert,
        label: zone.name,
        polygonNodes: zone.nodes,
      });
    }

    const location: JobCard["location"] = [];
    if (org) {
      location.push({ label: org.name, level: LocationLevel.Org });
    }
    if (site) {
      location.push({ label: site.name, level: LocationLevel.Site });
    }
    if (sensor?.humanName) {
      location.push({ label: sensor.humanName, level: LocationLevel.Sensor });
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
      status: cardStatus.parse(card.status),
      priority: derivePriority(card.severity, card.confidence),
      createdAt,
      location,
      sop: sopList.length > 0 ? sopList.join("\n") : null,
      description: null,
      imageUrl: sceneImageUrl(card.s3Key, card.s3Bucket),
      imageWidth,
      imageHeight,
      editable: true,
      zones,
      auditTrail: [
        {
          timestamp: createdAt,
          actor: { name: "SceneIQ", email: null },
          action: "created",
          note: `Job card raised from scan (confidence: ${card.confidence})`,
        },
      ],
    });
  }

  return items;
}
