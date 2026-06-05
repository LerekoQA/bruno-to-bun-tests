import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { sql } from "drizzle-orm";

import { mockJobCards } from "../sceneIq";
import { jobCardsTable } from "./jobCards";

const sqlite = new Database(":memory:");

export const mockDb = drizzle(sqlite, {
  schema: { jobCardsTable },
  casing: "snake_case",
});

mockDb.run(sql`
  CREATE TABLE IF NOT EXISTS job_cards (
    id TEXT PRIMARY KEY,
    org_id INTEGER NOT NULL,
    sensor_id_str TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    result_id TEXT NOT NULL,
    event_id TEXT NOT NULL,
    status TEXT NOT NULL,
    type TEXT NOT NULL,
    confidence REAL NOT NULL,
    severity REAL NOT NULL
  )
`);

const resultIds: Record<string, string> = {
  "a1b2c3d4-0001-4000-8000-000000000001": "r1000000-0000-4000-8000-000000000001",
  "a1b2c3d4-0002-4000-8000-000000000002": "r1000000-0000-4000-8000-000000000002",
  "a1b2c3d4-0003-4000-8000-000000000003": "r1000000-0000-4000-8000-000000000003",
};

for (const card of mockJobCards) {
  mockDb
    .insert(jobCardsTable)
    .values({
      id: card.id,
      orgId: card.orgId,
      sensorIdStr: card.sensorIdStr,
      entityId: card.entityId,
      resultId: resultIds[card.id] ?? "",
      eventId: card.eventId,
      status: card.status,
      type: card.jobCardType,
      confidence: card.confidence,
      severity: card.severity,
    })
    .run();
}
