import { integer, jsonb, pgTable, serial, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { alertEndPoints } from "./alertEndPoints";
import { users } from "./users";

export const alertWebUserEndPoint = pgTable(
  "alert_web_user_end_point",
  {
    id: serial().primaryKey(),
    userId: integer()
      .notNull()
      .references(() => users.id),
    endPointId: integer()
      .notNull()
      .references(() => alertEndPoints.id),
    meta: jsonb(),
    created: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  table => ({
    alertWebUserEndPointUnique: uniqueIndex("_alert_web_user_end_point_uc").on(table.userId, table.endPointId),
  }),
);
