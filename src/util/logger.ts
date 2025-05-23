import winston, { format } from "winston";

export const logger = winston.createLogger({
  level: "debug",
  format: winston.format.json(),
  defaultMeta: { service: "management-backend" },
  transports: [],
});

if (process.env.NODE_ENV === "production") {
  logger.add(new winston.transports.File({ filename: "error.log", level: "error" }));
  logger.add(new winston.transports.File({ filename: "output.log" }));
} else {
  const loggerFormat = format.combine(
    format.timestamp(),
    format.printf(info => {
      return `${info.timestamp}${info.label ? ` [${info.label}]` : ""} [${info.level.toUpperCase()}]: ${info.message}`;
    }),
    format.colorize({
      all: true,
    }),
  );
  logger.add(new winston.transports.Console({ format: loggerFormat }));
}

logger.info("Logger initialized");
