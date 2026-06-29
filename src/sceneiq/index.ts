import { Hono } from "hono";

import type { ValidatedVariables } from "../middleware/decodeUser";
import jobCardsRouter from "./routes/jobCards";

// SceneIQ module entry point — nothing outside src/sceneiq should import from
// inside the module except through this file.
const sceneIqRouter = new Hono<{ Variables: ValidatedVariables }>();

sceneIqRouter.route("/job-cards", jobCardsRouter);

export default sceneIqRouter;
