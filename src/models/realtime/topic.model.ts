import { z } from "@hono/zod-openapi";

import { ModelIdSchema } from "../common/modelId";

export enum TopicKind {
  Site = "site",
  // can extend with "org" | "alert"
}

export const SiteTopicSchema = z.templateLiteral([`${TopicKind.Site}:`, ModelIdSchema]);

export const ParsedTopicSchema = z.object({
  kind: z.enum(Object.values(TopicKind)),
  id: ModelIdSchema,
});

export type ParsedTopic = z.infer<typeof ParsedTopicSchema>;

// V1 has only one topic kind. Widen to a union when others land.
export const TopicSchema = SiteTopicSchema;
export type Topic = z.infer<typeof TopicSchema>;
