import { z } from "zod";

// Local wall-clock time of day ("HH:MM"), evaluated against the site's timezone
export const timeSchema = z.iso.time({ precision: -1 });
