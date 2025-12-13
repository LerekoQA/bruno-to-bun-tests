import winston, { format } from "winston";

export const logger = winston.createLogger({
  level: "debug",
  format: format.combine(winston.format.errors({ stack: true }), winston.format.json()),
  defaultMeta: { service: "management-backend" },
  transports: [],
});

if (process.env.NODE_ENV === "production") {
  logger.add(new winston.transports.File({ filename: "error.log", level: "error" }));
  logger.add(new winston.transports.File({ filename: "output.log" }));
  logger.add(new winston.transports.Console());
} else {
  const loggerFormat = format.combine(
    format.timestamp(),
    format.printf(info => {
      const location = info.file ? ` [${info.file}:${info.line}]` : "";
      return `${info.timestamp}${info.label ? ` [${info.label}]` : ""}${location} [${info.level.toUpperCase()}]: ${info.message}`;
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
  const cleanMessage = message.slice(0, MAX_HONO_LOG_MESSAGE_LENGTH).replace(ANSI_REGEX, "");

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
