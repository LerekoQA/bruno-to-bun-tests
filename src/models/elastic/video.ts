import { z } from "zod";

import { zEpochDate } from "../../util/zodHelpers";
import { ModelIdSchema } from "../common/modelId";

export const VideoSchema = z.object({
  trackId: z.string(),
  sensorId: ModelIdSchema,
  hubId: ModelIdSchema,
  siteId: ModelIdSchema,
  videoFilename: z.string(),
  filePath: z.string(),
  s3Url: z.string(),
  s3Bucket: z.string(),
  s3UrlSecondary: z.string(),
  s3BucketSecondary: z.string(),
  videoHeight: z.int(),
  videoWidth: z.int(),
  alertId: z.string(),
  created: zEpochDate,
});

export type Video = z.infer<typeof VideoSchema>;
