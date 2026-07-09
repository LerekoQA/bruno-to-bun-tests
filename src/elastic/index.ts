import { Client, HttpConnection } from "@elastic/elasticsearch";
import type { ClientOptions } from "@elastic/elasticsearch/lib/client";

import { insertUserActivity } from "../db/queries/timescale/userActivity";
import type { UserActivityModel } from "../models/elastic/userActivity";
import { convertCase } from "../util/cases";
import { logger } from "../util/logger";
import { sanitizeUrl } from "../util/password";
import { getIndexName } from "./util";

const clientOptions: ClientOptions = {
  node: process.env.DA_ELASTIC_URL,
  maxRetries: 5,
  compression: true,
  Connection: HttpConnection, // Needed for Bun compatibility
};

// Elasticsearch auth is optional. Local development will use no auth.
if (process.env.DA_ELASTIC_API_KEY) {
  clientOptions.auth = {
    apiKey: process.env.DA_ELASTIC_API_KEY,
  };
} else if (process.env.DA_ELASTIC_USER && process.env.DA_ELASTIC_PASS) {
  clientOptions.auth = {
    username: process.env.DA_ELASTIC_USER,
    password: process.env.DA_ELASTIC_PASS,
  };
}

export const elasticClient = new Client(clientOptions);

// `activityDetail` is the raw object stored as jsonb in Timescale; the ES
// doc gets the stringified version on `activity.strActivityDetail`.
export async function indexUserActivity(activity: UserActivityModel, activityDetail?: Record<string, unknown>): Promise<string> {
  // ES and the Timescale dual-write are independent - one being down must not skip the other,
  // or a real ES outage would silently drop activity history that nothing else can recover.
  const index = getIndexName(process.env.DA_USER_ACTIVITY_ALIAS);
  const [esId, timescaleId] = await Promise.all([
    elasticClient
      .index({ index, body: convertCase(activity, false) as Record<string, unknown> })
      .then(res => res._id)
      .catch((err: unknown) => {
        logger.error("Elasticsearch write failed (user activity)", err);
        return undefined;
      }),
    insertUserActivity({ ...activity, activityDetail }).catch((err: unknown) => {
      logger.error("Timescale dual-write failed (user activity)", err);
      return undefined;
    }),
  ]);

  // ES is authoritative during cutover, so prefer its id when both succeeded.
  if (esId !== undefined) {
    return esId;
  }
  if (timescaleId !== undefined) {
    return timescaleId;
  }
  throw new Error("Failed to write user activity to both Elasticsearch and Timescale");
}

let elasticReady = false;
let lastElasticCheck = Date.now();
const ELASTIC_STALE_TIMEOUT = 5000;

async function testElasticConnection() {
  try {
    const index = getIndexName(process.env.DA_USER_ACTIVITY_ALIAS);
    // Perform a lightweight read operation to ensure we can read from the index
    await elasticClient.search({ index, size: 0 });

    if (!elasticReady) {
      logger.info("Elasticsearch connection established", { url: sanitizeUrl(process.env.DA_ELASTIC_URL) });
    }
    elasticReady = true;
  } catch (_error) {
    logger.warn("Elasticsearch connection failed", { url: sanitizeUrl(process.env.DA_ELASTIC_URL) });
    elasticReady = false;
  }
  lastElasticCheck = Date.now();
}

export async function checkElasticConnection(): Promise<boolean> {
  if (lastElasticCheck + ELASTIC_STALE_TIMEOUT < Date.now()) {
    await testElasticConnection();
  }
  return elasticReady;
}

testElasticConnection();
