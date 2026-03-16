import { Hono } from "hono";

import { predefinedNotes } from "../../config/predefinedNotes";
import type { VmsValidatedVariables } from "../../middleware/decodeVmsUser";

const notesRouter = new Hono<{ Variables: VmsValidatedVariables }>();

notesRouter.get("/predefined", async c => {
  return c.json({ notes: predefinedNotes });
});

export default notesRouter;
