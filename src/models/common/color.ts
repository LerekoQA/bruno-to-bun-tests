import { z } from "zod";

// we use regex instead native `z.hex()` because it expects only
// digits which require us to build addition validation pipes
export const zHexColor = z.string().regex(/^#[0-9A-Fa-f]{3,8}$/);
