import { Hono } from "hono";
import { except } from "hono/combine";
import { decodeVmsUser } from "../../middleware/decodeVmsUser";
import { apiPrefix } from "../../util/config";
import alertStreamRouter from "./alertStream";
import alertThumbnailRouter from "./alertThumbnail";
import alertsRouter from "./alerts";
import authRouter from "./auth";
import notesRouter from "./notes";
import preferencesRouter from "./preferences";
import sensorsRouter from "./sensors";
import sitesRouter from "./sites";
import streamsRouter from "./streams";

const vmsRouter = new Hono();

vmsRouter.use(
  "/*",
  except([`${apiPrefix}/vms/auth/login`, `${apiPrefix}/vms/auth/refresh`, `${apiPrefix}/vms/alerts/thumbnail`], decodeVmsUser),
);
vmsRouter.route("/auth", authRouter);
vmsRouter.route("/alerts/thumbnail", alertThumbnailRouter);
vmsRouter.route("/alerts/stream", alertStreamRouter);
vmsRouter.route("/alerts", alertsRouter);
vmsRouter.route("/sites", sitesRouter);
vmsRouter.route("/sensors", sensorsRouter);
vmsRouter.route("/preferences", preferencesRouter);
vmsRouter.route("/notes", notesRouter);
vmsRouter.route("/streams", streamsRouter);
vmsRouter.get("/alive", async c => {
  return c.json({ message: "VMS is alive" });
});

export default vmsRouter;
