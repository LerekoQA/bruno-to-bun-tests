import { randomUUIDv7 } from "bun";
import { eq } from "drizzle-orm";

import type { ModelId } from "../../../models/common/modelId";
import { logger } from "../../../util/logger";
import { alert } from "../../schemas/timescale/alert";
import { eventFlags, FlaggableType } from "../../schemas/timescale/eventFlags";
import { timescale } from "../../timescale";
import { IMPROVE_ACCURACY_FLAG } from "./eventFlags";

// Atomically toggle suppress_flag and (when silencing) raise the improve-accuracy
// flag — mirrors the single-doc ES update so the two columns/rows can't diverge.
// If no alert row exists yet (cutover gap), the transaction is a no-op and we
// skip the flag insert so we don't leave an orphan row pointing at a missing alert.
export async function setAlertSuppressionAtomic(params: {
  alertId: string;
  suppressFlag: boolean;
  reason: string | undefined;
  userId: ModelId;
  username: string;
  flaggedAt: Date;
}): Promise<void> {
  await timescale.transaction(async tx => {
    const updated = await tx
      .update(alert)
      .set({ suppressFlag: params.suppressFlag })
      .where(eq(alert.id, params.alertId))
      .returning({ id: alert.id });
    if (updated.length === 0) {
      logger.warn("setAlertSuppressionAtomic: no Timescale alert row for trackId; skipping flag write", {
        alertId: params.alertId,
        suppressFlag: params.suppressFlag,
      });
      return;
    }
    if (params.suppressFlag) {
      await tx.insert(eventFlags).values({
        id: randomUUIDv7(),
        flaggableType: FlaggableType.Alert,
        flaggableId: params.alertId,
        flagType: IMPROVE_ACCURACY_FLAG,
        flagReason: params.reason ?? null,
        flaggedByUsername: params.username,
        flaggedByUserId: params.userId,
        flaggedAt: params.flaggedAt,
      });
    }
  });
}
