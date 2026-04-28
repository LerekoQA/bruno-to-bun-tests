import type { Context } from "hono";
import { tryGetContext } from "hono/context-storage";
import winston, { format } from "winston";

const injectRequestContext = format(info => {
  const logContext = tryGetContext()?.get("logContext");
  if (!logContext) {
    return info;
  }
  for (const [k, v] of Object.entries(logContext)) {
    if (info[k] === undefined && v !== undefined) {
      info[k] = v;
    }
  }
  return info;
});

/** Merge fields into the per-request log context — included on every subsequent log line in this request. */
export function addLogContext(c: Context, fields: Record<string, unknown>): void {
  c.set("logContext", { ...c.get("logContext"), ...fields });
}

function formatMeta(meta: Record<string, unknown>): string {
  return Object.entries(meta)
    .map(([k, v]) => {
      let valueString: string;
      if (typeof v === "object") {
        valueString = JSON.stringify(v);
      } else {
        valueString = `${v}`;
      }

      return `${k}=${valueString}`;
    })
    .join(" ");
}

export const logger = winston.createLogger({
  level: process.env.DA_LOG_LEVEL || "info",
  format: format.combine(injectRequestContext(), winston.format.errors({ stack: true }), winston.format.json()),
  defaultMeta: { service: "management-backend" },
  transports: [],
});

if (process.env.NODE_ENV === "production") {
  // stdout is captured by the container log aggregator — no file sinks needed
  logger.add(new winston.transports.Console());
} else {
  const loggerFormat = format.combine(
    injectRequestContext(),
    format.timestamp(),
    format.printf(info => {
      const { timestamp, label, file, line, level, message, service, ...meta } = info;
      const location = file ? ` [${file}:${line}]` : "";
      // Format meta as key=value pairs, print in grey instead of default color
      const metaStr = Object.keys(meta).length ? ` \x1b[90m${formatMeta(meta)}` : "";
      return `${timestamp}${label ? ` [${label}]` : ""}${location} [${level.toUpperCase()}]: ${message}${metaStr}`;
    }),
    format.colorize({
      all: true,
    }),
  );
  logger.add(new winston.transports.Console({ format: loggerFormat }));
}

// Custom logger for hono debug outputs
const MAX_HONO_LOG_MESSAGE_LENGTH = 500;
// Used for removing color codes from logs
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escape codes require control characters
const ANSI_REGEX = /\u001b\[\d+m/g;

export const customHonoLogFunction = (message: string, ...rest: string[]) => {
  const cleanMessage = message
    .slice(0, MAX_HONO_LOG_MESSAGE_LENGTH)
    .replace(ANSI_REGEX, "")
    .replace(/token=[^\s&]*/gi, "token=*****"); // Remove any tokens from logs

  // Parse response logs: "--> METHOD /path STATUS TIMEms"
  const responseMatch = cleanMessage.match(/^-->\s+(\w+)\s+(\S+)\s+(\d+)\s+(\d+)\s*ms$/);
  if (responseMatch) {
    const [, method, route, status, responseTime] = responseMatch;
    const isError = Number(status) >= 400;

    logger.log(isError ? "warn" : "debug", cleanMessage, {
      label: "hono-logger",
      method,
      route,
      status: Number(status),
      responseTimeMs: Number(responseTime),
    });
    return;
  }

  // Parse request logs: "<-- METHOD /path"
  const requestMatch = cleanMessage.match(/^<--\s+(\w+)\s+(\S+)$/);
  if (requestMatch) {
    const [, method, route] = requestMatch;
    logger.debug(cleanMessage, {
      label: "hono-logger",
      method,
      route,
    });
    return;
  }

  logger.debug(message, ...rest, { label: "hono-logger" });
};

logger.info("Logger initialized");
