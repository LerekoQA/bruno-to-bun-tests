import { randomUUIDv7 } from "bun";
import { and, eq, gte } from "drizzle-orm";

import type { ModelId } from "../../../models/common/modelId";
import { eventFlags } from "../../schemas/timescale/eventFlags";
import { timescale } from "../../timescale";

export const IMPROVE_ACCURACY_FLAG = "improve_accuracy";

export type FlaggableType = "alert" | "inference";

// Set or clear the improve-accuracy flag. `flaggableId` must be the target's UUIDv7
// row id (alert.id / inference.id), NOT its track_id, so the `id >= flaggableId`
// chunk-pruning bound on delete is valid.
export async function setImproveAccuracyFlag(params: {
  flaggableType: FlaggableType;
  flaggableId: string;
  flagged: boolean;
  reason: string | undefined;
  userId: ModelId;
  username: string;
  flaggedAt: Date;
}): Promise<void> {
  if (params.flagged) {
    await timescale.insert(eventFlags).values({
      id: randomUUIDv7(),
      flaggableType: params.flaggableType,
      flaggableId: params.flaggableId,
      flagType: IMPROVE_ACCURACY_FLAG,
      flagReason: params.reason ?? null,
      flaggedByUsername: params.username,
      flaggedByUserId: params.userId,
      flaggedAt: params.flaggedAt,
    });
    return;
  }
  // Flag rows are created after the flaggable, so `id >= flaggableId`
  // always holds for matching rows and prunes older chunks at plan time.
  await timescale
    .delete(eventFlags)
    .where(
      and(
        eq(eventFlags.flaggableType, params.flaggableType),
        eq(eventFlags.flaggableId, params.flaggableId),
        eq(eventFlags.flagType, IMPROVE_ACCURACY_FLAG),
        gte(eventFlags.id, params.flaggableId),
      ),
    );
}
