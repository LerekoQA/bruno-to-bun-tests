import { z } from "zod";

const LegacySopSchema = z.object({
  site_sop: z.array(z.string()).optional(),
  camera_sop: z
    .array(
      z.object({
        sensor_id_str: z.string(),
        sop_list: z.array(z.string()),
      }),
    )
    .optional(),
});

const parseLegacySop = (meta: Record<string, unknown>) => {
  if (typeof meta.sop !== "string") {
    return null;
  }

  try {
    return LegacySopSchema.safeParse(JSON.parse(meta.sop));
  } catch {
    return null;
  }
};

export const extractSiteSop = (meta: Record<string, unknown>): string[] => {
  const parsed = parseLegacySop(meta);

  if (!parsed?.success) {
    return [];
  }

  return parsed.data.site_sop ?? [];
};

export const extractSensorSop = (meta: Record<string, unknown>, sensorIdStr: string): string[] => {
  const parsed = parseLegacySop(meta);

  if (!parsed?.success) {
    return [];
  }

  return parsed.data.camera_sop?.find(c => c.sensor_id_str === sensorIdStr)?.sop_list ?? [];
};
