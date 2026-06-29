import { desc, inArray } from "drizzle-orm";
import { z } from "zod";

import { getAlertImageUrl } from "../../../s3";
import { type JobCard, JobCardPriority, JobCardStatus, LocationLevel, ZoneCategory, ZoneType } from "../../../sceneiq/models/jobCardList";
import { uuidv7ToMs } from "../../../util/uuidv7";
import { db } from "../..";
import { orgs } from "../../schemas/orgs";
import { sensors } from "../../schemas/sensors";
import { sites } from "../../schemas/sites";
import { jobCard } from "../../schemas/timescale/jobCard";
import { tideoObservation } from "../../schemas/timescale/tideoObservation";
import { tideoResult } from "../../schemas/timescale/tideoResult";
import { timescale } from "../../timescale";

// Exclusion polygons live in a 512x512 segmentation frame; alert zones (sensor.advanced_alert_zones,
// authored in the VGA standard_image frame) are scaled into the same frame so the FE renders both in one space.
const REFERENCE_FRAME = 512;

// Pipeline status is created|active|replaced; "created" (and anything unexpected) maps to active.
const cardStatus = z.enum(JobCardStatus).catch(JobCardStatus.Active);

// tideo_result.payload. protojson omits zero-valued ints, so a missing x/y reads as 0.
const PolygonsSchema = z
  .object({
    polygons: z.array(z.object({ vertices: z.array(z.object({ x: z.number().catch(0), y: z.number().catch(0) })).catch([]) })).catch([]),
  })
  .catch({ polygons: [] });

const PRIORITY_BY_LEVEL: Record<number, JobCardPriority> = { 1: JobCardPriority.High, 2: JobCardPriority.Medium, 3: JobCardPriority.Low };

// PLACEHOLDER (Johan, 2026-06-25): real data only carries 0|1, so only active/replaced resolve to high. Tune later.
function derivePriority(severity: number, confidence: number): JobCardPriority | null {
  return PRIORITY_BY_LEVEL[(severity + confidence) / 2] ?? null;
}

// advanced_alert_zones values are stringified Python tuple-lists of pixels, e.g. "[(0, 0), (639, 0)]".
function parseTupleListPx(value: unknown): { x: number; y: number }[] {
  if (typeof value !== "string") {
    return [];
  }
  return [...value.matchAll(/\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)/g)].map(m => ({ x: Number(m[1]), y: Number(m[2]) }));
}

// Named alert zones (keys !== "full_image"), scaled into the 512 frame; full_image gives the source dims.
function alertZones(advancedAlertZones: unknown): { name: string; nodes: { x: number; y: number }[] }[] {
  if (advancedAlertZones == null || typeof advancedAlertZones !== "object") {
    return [];
  }
  const zones = advancedAlertZones as Record<string, unknown>;
  const fullImage = parseTupleListPx(zones.full_image);
  const sourceWidth = Math.max(1, fullImage.length ? Math.max(...fullImage.map(n => n.x)) + 1 : REFERENCE_FRAME);
  const sourceHeight = Math.max(1, fullImage.length ? Math.max(...fullImage.map(n => n.y)) + 1 : REFERENCE_FRAME);
  return Object.entries(zones)
    .filter(([name]) => name !== "full_image")
    .map(([name, value]) => ({
      name,
      nodes: parseTupleListPx(value).map(n => ({
        x: Math.round((n.x * REFERENCE_FRAME) / sourceWidth),
        y: Math.round((n.y * REFERENCE_FRAME) / sourceHeight),
      })),
    }))
    .filter(zone => zone.nodes.length > 0);
}

// tideo_observation stores one s3_key ("events/{entity}/{event}/0"); reuse getAlertImageUrl (dir + filename).
function signImageUrl(observation: { s3Bucket: string | null; s3Key: string | null } | undefined): string | null {
  if (!observation?.s3Key) {
    return null;
  }
  const slash = observation.s3Key.lastIndexOf("/");
  return getAlertImageUrl(observation.s3Key.slice(0, slash), observation.s3Key.slice(slash + 1), observation.s3Bucket ?? "alerts");
}

// SceneIQ phase-1 read: job_card (timescale) -> tideo_result (polygons) -> tideo_observation (image),
// with identity (sensor/site/org + alert zones) resolved from the main DB. Newest-first, org-filtered.
export async function listJobCards(orgId?: number): Promise<JobCard[]> {
  const cards = await timescale.select().from(jobCard).orderBy(desc(jobCard.id));
  if (cards.length === 0) {
    return [];
  }

  const resultRows = await timescale
    .select()
    .from(tideoResult)
    .where(inArray(tideoResult.id, [...new Set(cards.map(c => c.resultId))]));
  const resultById = new Map(resultRows.map(r => [r.id, r]));

  const eventIds = [...new Set(resultRows.map(r => r.eventId))];
  const observationRows = eventIds.length
    ? await timescale.select().from(tideoObservation).where(inArray(tideoObservation.eventId, eventIds))
    : [];
  const observationByEvent = new Map(observationRows.map(o => [o.eventId, o]));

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
  const siteRows = siteIds.length
    ? await db.select({ id: sites.id, name: sites.name, orgId: sites.orgId }).from(sites).where(inArray(sites.id, siteIds))
    : [];
  const siteById = new Map(siteRows.map(s => [s.id, s]));

  const orgIds = [...new Set(siteRows.map(s => s.orgId).filter((v): v is number => v != null))];
  const orgRows = orgIds.length ? await db.select({ id: orgs.id, name: orgs.name }).from(orgs).where(inArray(orgs.id, orgIds)) : [];
  const orgById = new Map(orgRows.map(o => [o.id, o]));

  const items: JobCard[] = [];
  for (const card of cards) {
    const sensor = sensorByEntity.get(card.entityId);
    const site = sensor?.siteId != null ? siteById.get(sensor.siteId) : undefined;
    if (orgId != null && site?.orgId !== orgId) {
      continue;
    }

    const org = site?.orgId != null ? orgById.get(site.orgId) : undefined;
    const result = resultById.get(card.resultId);
    const subtype = card.type.split(/[_-]/)[0] ?? card.type;
    const exclusionLabel = `${subtype.charAt(0).toUpperCase()}${subtype.slice(1)} exclusion`;

    const zones: JobCard["zones"] = PolygonsSchema.parse(result?.payload ?? {})
      .polygons.map((polygon, index) => ({
        id: `excl-${index}`,
        zoneType: ZoneType.Exclude,
        category: ZoneCategory.Exclusion,
        label: `${exclusionLabel} ${index + 1}`,
        polygonNodes: polygon.vertices,
      }))
      .filter(zone => zone.polygonNodes.length > 0);
    for (const zone of alertZones(sensor?.advancedAlertZones)) {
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

    const createdAt = new Date(uuidv7ToMs(card.id)).toISOString();
    items.push({
      id: card.id,
      siteId: site ? String(site.id) : null,
      sensorId: sensor?.sensorIdStr ?? null,
      title: null,
      cardType: "exclusion_zones",
      status: cardStatus.parse(card.status),
      priority: derivePriority(card.severity, card.confidence),
      createdAt,
      location,
      sop: null,
      description: null,
      imageUrl: signImageUrl(result ? observationByEvent.get(result.eventId) : undefined),
      imageWidth: REFERENCE_FRAME,
      imageHeight: REFERENCE_FRAME,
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
