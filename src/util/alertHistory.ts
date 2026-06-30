import { getSensorNamesByIds } from "../db/queries/sensors";
import { getSiteNotes } from "../db/queries/siteNotes";
import { getAlertDetectionsByEventIds, getRepresentativeDetectionsByEventIds } from "../db/queries/timescale/alertHistory";
import { listEvents } from "../db/queries/timescale/event";
import { getEventByIdTs } from "../db/queries/timescale/eventDetail";
import type { EventRow } from "../db/schemas/timescale/event";
import { type AlertHistoryItem, HistoryItemType } from "../models/alertHistory";
import type { ModelId } from "../models/common/modelId";
import { uuidv7ToMs } from "./uuidv7";
import { SortOrder } from "../models/common/sort";

const HISTORY_WINDOW_MS = 10 * 60 * 1000;
const SIDE_CAP = 10;

export async function fetchAlertHistory(params: { siteId: ModelId; targetEventId: string; center: number }): Promise<AlertHistoryItem[]> {
  const { siteId, targetEventId, center } = params;
  const windowStart = center - HISTORY_WINDOW_MS;
  const windowEnd = center + HISTORY_WINDOW_MS;

  const [before, after, targetEvent, noteRows] = await Promise.all([
    listEvents({ siteIds: [siteId], startTime: windowStart, endTime: center, limit: SIDE_CAP, order: SortOrder.Desc }),
    listEvents({ siteIds: [siteId], startTime: center, endTime: windowEnd, limit: SIDE_CAP, order: SortOrder.Asc }),
    getEventByIdTs(targetEventId),
    getSiteNotes(siteId, { startDate: new Date(windowStart), endDate: new Date(windowEnd) }),
  ]);

  const byId = new Map<string, EventRow>();
  for (const row of [...before.rows, ...after.rows]) {
    byId.set(row.id, row);
  }
  if (targetEvent) {
    byId.set(targetEvent.id, targetEvent);
  }

  const rows = [...byId.values()].sort((a, b) => uuidv7ToMs(a.id) - uuidv7ToMs(b.id));
  const first = rows[0];
  const last = rows[rows.length - 1];

  const sensorIds = [...new Set(rows.map(row => row.sensorId))];
  const bounds = first && last ? { minId: first.id, maxId: last.id } : undefined;
  const alertedIds = rows.filter(row => row.alert).map(row => row.id);
  const nonAlertedIds = rows.filter(row => !row.alert).map(row => row.id);

  const [sensorRows, alertDetections, inferenceDetections] = await Promise.all([
    getSensorNamesByIds(sensorIds, true),
    bounds ? getAlertDetectionsByEventIds(alertedIds, bounds) : new Map(),
    bounds ? getRepresentativeDetectionsByEventIds(nonAlertedIds, bounds) : new Map(),
  ]);

  const sensorNames = new Map(sensorRows.map(s => [s.id, s.humanName]));

  const eventRecords: AlertHistoryItem[] = rows.map(row => ({
    type: HistoryItemType.Event,
    id: row.id,
    trackId: row.trackId,
    created: new Date(uuidv7ToMs(row.id)).toISOString(),
    sensorHumanName: sensorNames.get(row.sensorId) ?? "",
    alert: row.alert,
    objectDetections: (row.alert ? alertDetections.get(row.id) : inferenceDetections.get(row.id)) ?? [],
  }));

  const noteRecords: AlertHistoryItem[] = noteRows.map(note => ({
    ...note,
    created: note.created.toISOString(),
    type: HistoryItemType.Note,
  }));

  return [...eventRecords, ...noteRecords].sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
}
