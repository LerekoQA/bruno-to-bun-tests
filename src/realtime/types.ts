import type { ServerWebSocket } from "bun";

import type { BunWebSocketData } from "hono/bun";
import type { WSContext } from "hono/ws";

import type { UserContextState } from "../models/realtime/event.model";

export type DeepAlertServerWebSocket = ServerWebSocket<BunWebSocketData & UserContextState>;
export type DeepAlertWSContext = WSContext<DeepAlertServerWebSocket>;
