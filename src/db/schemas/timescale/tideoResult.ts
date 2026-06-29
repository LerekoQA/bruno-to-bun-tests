import { jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";

// TimescaleDB hypertable — workflow-engine result for a tideo event. SceneIQ reads exclusion-zone
// results, whose payload is { polygons: [{ vertices: [{ x, y }] }] } in pixels on a 512x512 frame.
export const tideoResult = pgTable("tideo_result", {
  id: uuid().primaryKey(),
  eventId: uuid().notNull(),
  entityId: uuid().notNull(),
  interpreterName: text().notNull(),
  interpreterVersion: text().notNull(),
  resultType: text().notNull(),
  schemaVersion: text().notNull(),
  payload: jsonb().notNull(),
});
