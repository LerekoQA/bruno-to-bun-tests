import type { estypes } from "@elastic/elasticsearch";
import z from "zod";

import { convertCase } from "../util/cases";
import { logger } from "../util/logger";
import { getSchemaKeys } from "../util/zodHelpers";
import { elasticClient } from "./index";

type TrackIdDocSchemaType = z.ZodObject<z.ZodRawShape> & z.ZodType<{ trackId: string }>;
export type TrackIdDoc = { trackId: string; created: number };
/**
 * Search for documents in the given index associated with the given events by trackId.
 * @param index The index or alias to search in
 * @param schema The Zod schema of the documents being returned
 * @param events The list of events to search for documents associated with
 * @param limit The maximum number of documents to return
 * @param clockSkewLeeway The amount of time to allow for clock skew between the events and matching documents
 * @param conditions Additional Elasticsearch conditions to apply to the search
 */
export async function crossMatchDocuments<TSchema extends TrackIdDocSchemaType>(
  index: string,
  schema: TSchema,
  events: TrackIdDoc[],
  limit = 0,
  clockSkewLeeway = 10 * 1000,
  conditions: estypes.QueryDslQueryContainer[] = [],
): Promise<Map<string, z.infer<TSchema>[]>> {
  const trackIdSet = new Set<string>();
  const itemMap = new Map<string, z.infer<TSchema>[]>();

  let minCreatedTime = Number.MAX_VALUE;
  let maxCreatedTime = -Number.MAX_VALUE;
  for (const event of events) {
    trackIdSet.add(event.trackId);
    minCreatedTime = Math.min(minCreatedTime, event.created);
    maxCreatedTime = Math.max(maxCreatedTime, event.created);
  }

  if (!trackIdSet.size) {
    return itemMap;
  }
  conditions.push({ terms: { track_id: Array.from(trackIdSet) } });
  conditions.push({ range: { created: { gt: minCreatedTime - clockSkewLeeway, lt: maxCreatedTime + clockSkewLeeway } } });

  const res = await elasticClient.search({
    index,
    query: { bool: { must: conditions } },
    size: limit > 0 ? limit : undefined,
    _source: getSchemaKeys(schema, true),
  });

  logger.debug(`Found ${res.hits.hits.length} documents under index ${index} in ${res.took}ms`);

  const hitMapper = (hit: estypes.SearchHit) => {
    const source = convertCase(hit._source);
    return typeof source === "object" ? { ...source, id: hit._id } : source;
  };

  const items = z.array(schema).parse(res.hits.hits.map(hitMapper)) as z.infer<TSchema>[];

  for (const item of items) {
    const trackId = item.trackId;
    let itemList = itemMap.get(trackId);
    if (!itemList) {
      itemList = [];
      itemMap.set(trackId, itemList);
    }
    itemList.push(item);
  }
  return itemMap;
}
