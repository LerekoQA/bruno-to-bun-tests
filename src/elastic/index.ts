import { Client, type ClientOptions, HttpConnection } from "@elastic/elasticsearch";
import type { UserActivityModel } from "../models/elastic/userActivity";
import { convertCase } from "../util/cases";
import { getIndexName } from "./util";

const clientOptions: ClientOptions = {
  node: process.env.DA_ELASTIC_URL,
  maxRetries: 5,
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

// Index a user activity and returns the id of the document
export async function indexUserActivity(activity: UserActivityModel): Promise<string> {
  const index = getIndexName(process.env.DA_USER_ACTIVITY_ALIAS);
  const res = await elasticClient.index({ index, body: convertCase(activity, false) as Record<string, unknown> });
  return res._id;
}
