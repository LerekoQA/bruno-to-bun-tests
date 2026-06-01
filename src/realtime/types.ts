import type { ServerWebSocket } from "bun";
import type { BunWebSocketData } from "hono/bun";
import type { UserContextState } from "../models/realtime/event.model";
import type { WSContext } from "hono/ws";

export type DeepAlertServerWebSocket = ServerWebSocket<BunWebSocketData & UserContextState>;
export type DeepAlertWSContext = WSContext<DeepAlertServerWebSocket>;
