import type { estypes } from "@elastic/elasticsearch";
import { format } from "date-fns";

import { convertCase } from "../util/cases";

export function getIndexName(alias: string, date?: Date) {
  const suffix = format(date ?? new Date(), "yyyy-M");
  return `${alias}_${suffix}`;
}

// Combines the id, version and source of an elastic search hit into a single object
export function mapElasticHits(hits: estypes.SearchHit[]) {
  const objects = [];

  for (const hit of hits) {
    if (!hit._source) {
      continue;
    }
    objects.push({ id: hit._id, version: hit._version, index: hit._index, ...(convertCase(hit._source) as Record<string, unknown>) });
  }
  return objects;
}
