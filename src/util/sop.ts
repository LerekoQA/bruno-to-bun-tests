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

type NormalizedSop = { siteSop: string[]; cameraSop: { sensorIdStr: string; sopList: string[] }[] };

function tryParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

// meta.sop has taken several production shapes: the {site_sop, camera_sop} envelope, a bare
// array of strings, or freeform text/HTML. Anything unrecognized becomes one site-wide entry.
function normalizeSop(meta: Record<string, unknown>): NormalizedSop {
  const raw = meta.sop;
  if (typeof raw !== "string" || raw.trim() === "") {
    return { siteSop: [], cameraSop: [] };
  }

  const parsed = tryParseJson(raw);
  if (parsed !== undefined) {
    const legacy = LegacySopSchema.safeParse(parsed);
    if (legacy.success) {
      return {
        siteSop: legacy.data.site_sop ?? [],
        cameraSop: (legacy.data.camera_sop ?? []).map(c => ({ sensorIdStr: c.sensor_id_str, sopList: c.sop_list })),
      };
    }

    const stringArray = z.array(z.string()).safeParse(parsed);
    if (stringArray.success) {
      return { siteSop: stringArray.data, cameraSop: [] };
    }
  }

  return { siteSop: [raw], cameraSop: [] };
}

export const extractSiteSop = (meta: Record<string, unknown>): string[] => normalizeSop(meta).siteSop;

export const extractSensorSop = (meta: Record<string, unknown>, sensorIdStr: string): string[] => {
  const { siteSop, cameraSop } = normalizeSop(meta);
  const cameraSpecific = cameraSop.find(c => c.sensorIdStr === sensorIdStr)?.sopList;
  return cameraSpecific?.length ? cameraSpecific : siteSop;
};
