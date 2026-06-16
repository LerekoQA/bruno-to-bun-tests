import { Hono } from "hono";
import { except } from "hono/combine";
import { requireWebAlertsRole } from "../../guards/webRole";
import { checkWsTicket } from "../../middleware/checkWsTicket";
import { decodeVmsUser } from "../../middleware/decodeVmsUser";
import { apiPrefix } from "../../util/config";
import alertStreamRouter from "./alertStream";
import alertsRouter from "./alerts";
import alertThumbnailRouter from "./alertThumbnail";
import authRouter from "./auth";
import notesRouter from "./notes";
import preferencesRouter from "./preferences";
import realtimeRouter, { wsUpgradeHandler } from "./realtime";
import sensorsRouter from "./sensors";
import sitesRouter from "./sites";
import streamsRouter from "./streams";
import usersRouter from "./users";

const vmsRouter = new Hono();

const unauthedPaths = [
  `${apiPrefix}/vms/auth/login`,
  `${apiPrefix}/vms/auth/refresh`,
  `${apiPrefix}/vms/alerts/thumbnail`,
  `${apiPrefix}/vms/ws`,
];

vmsRouter.use("/*", except(unauthedPaths, decodeVmsUser));
vmsRouter.use("/*", except(unauthedPaths, requireWebAlertsRole));
vmsRouter.route("/auth", authRouter);
vmsRouter.route("/alerts/thumbnail", alertThumbnailRouter);
vmsRouter.route("/alerts/stream", alertStreamRouter);
vmsRouter.route("/alerts", alertsRouter);
vmsRouter.route("/sites", sitesRouter);
vmsRouter.route("/sensors", sensorsRouter);
vmsRouter.route("/preferences", preferencesRouter);
vmsRouter.route("/notes", notesRouter);
vmsRouter.route("/streams", streamsRouter);
vmsRouter.route("/realtime", realtimeRouter);
vmsRouter.route("/users", usersRouter);
vmsRouter.get("/ws", checkWsTicket, wsUpgradeHandler);
vmsRouter.get("/alive", async c => {
  return c.json({ message: "VMS is alive" });
});

export default vmsRouter;
