import { z } from "@hono/zod-openapi";
import { drizzle } from "drizzle-orm/postgres-js";

import packageDef from "../../package.json";
import { createConnectionCheck } from "./connectionCheck";
import { alert } from "./schemas/timescale/alert";
import { escalatedAlerts } from "./schemas/timescale/escalatedAlerts";
import { event } from "./schemas/timescale/event";
import { eventFlags } from "./schemas/timescale/eventFlags";
import { eventReview } from "./schemas/timescale/eventReview";
import { inference } from "./schemas/timescale/inference";
import { jobCard } from "./schemas/timescale/jobCard";
import { siteHealth } from "./schemas/timescale/siteHealth";
import { tideoObservation } from "./schemas/timescale/tideoObservation";
import { tideoResult } from "./schemas/timescale/tideoResult";
import { userActivity } from "./schemas/timescale/userActivity";
import { video } from "./schemas/timescale/video";

const url = new URL(process.env.DA_TIMESCALE_DB_CONNECTION_STRING);
if (!url.searchParams.has("application_name")) {
  url.searchParams.set("application_name", packageDef.name);
}

export const timescale = drizzle(url.toString(), {
  casing: "snake_case",
  logger: z.stringbool().default(false).parse(process.env.DA_DEBUG_SQL),
  schema: {
    alert,
    escalatedAlerts,
    event,
    eventFlags,
    eventReview,
    inference,
    jobCard,
    siteHealth,
    tideoObservation,
    tideoResult,
    userActivity,
    video,
  },
});

export const checkTimescaleConnection = createConnectionCheck(timescale, "Timescale", process.env.DA_TIMESCALE_DB_CONNECTION_STRING);

export type Timescale = typeof timescale;
