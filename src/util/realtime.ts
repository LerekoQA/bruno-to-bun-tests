import type { ModelId } from "../models/common/modelId";
import { ServerEventType } from "../models/realtime/event.model";
import type { BroadcastEvent } from "../realtime/broadcast";
import { siteTopic } from "../realtime/topics";

export const getMuteEventData = (
  siteId: ModelId,
  userId: ModelId,
  muteUntil: Date | null,
  sensorId?: ModelId,
  reason?: string,
): BroadcastEvent => {
  const base = {
    topic: siteTopic(siteId),
    siteId,
    muted: muteUntil != null,
    ...(muteUntil && { muteExpiry: muteUntil.getTime(), reason }),
    userId,
  };

  if (sensorId != null) {
    return { ...base, type: ServerEventType.SensorMute, sensorId };
  }

  return { ...base, type: ServerEventType.SiteMute };
};
