import { Hono } from "hono";

import alertThumbnailRouter from "@/routes/vms/alertThumbnail";

const mediaRouter = new Hono();

// Reuses the VMS alert-thumbnail router on a non-VMS, token-authenticated path.
mediaRouter.route("/alert-thumbnail", alertThumbnailRouter);

export default mediaRouter;
