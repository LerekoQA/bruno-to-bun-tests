import { canVmsAccessSites } from "../guards/vmsAccess";
import type { ModelId } from "../models/common/modelId";
import { type ParsedTopic, ParsedTopicSchema, TopicSchema, type Topic, TopicKind } from "../models/realtime/topic.model";

export function parseTopic(topic: string): ParsedTopic | null {
  if (!TopicSchema.safeParse(topic).success) {
    return null;
  }

  const [kind, rawId] = topic.split(":") as [TopicKind, string];
  const result = ParsedTopicSchema.safeParse({ kind, id: Number(rawId) });
  return result.success ? result.data : null;
}

export function siteTopic(siteId: ModelId): Topic {
  return `${TopicKind.Site}:${siteId}` as Topic;
}

export async function canAccessTopic(topic: Topic, userId: ModelId, orgIds: ModelId[]): Promise<boolean> {
  const parsed = parseTopic(topic);

  if (!parsed) {
    return false;
  }

  switch (parsed.kind) {
    case TopicKind.Site:
      return canVmsAccessSites([parsed.id], userId, orgIds);
  }
}
