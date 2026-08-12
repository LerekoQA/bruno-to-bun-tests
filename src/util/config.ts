import { z } from "zod";

import { logger } from "./logger";

export const apiPrefix = process.env.DA_API_BASE_PATH || "/api/v2.0";

// Base-URL env var; trailing slashes are tolerated for now but logged so the
// deployment config gets cleaned up.
export const baseUrlEnv = (name: string, fallback: string): string => {
  const value = process.env[name] || fallback;
  if (value.endsWith("/")) {
    logger.warn(`${name}="${value}" has a trailing slash; update the deployment config to remove it`);
    return value.replace(/\/+$/, "");
  }
  return value;
};

// Positive-number env var; falls back for unset or invalid (NaN/zero/negative) values.
export const positiveEnv = (name: string, fallback: number): number =>
  z.coerce
    .number()
    .positive()
    .catch(() => {
      // Raw var, not ctx.input: zod passes the coerced value, so an unset var arrives as NaN and warns.
      if (process.env[name] !== undefined) {
        logger.warn(`ignoring invalid ${name}="${process.env[name]}"; using ${fallback}`);
      }
      return fallback;
    })
    .parse(process.env[name]);

export function checkConfig() {
  if (!process.env.DA_DB_CONNECTION_STRING) {
    throw new Error("Database connection string is not set");
  }
  if (!process.env.DA_JWT_SECRET_KEY) {
    throw new Error("JWT secret key is not set");
  }
  if (!process.env.DA_INFERENCE_IMAGE_JWT_SECRET) {
    throw new Error("Inference image JWT secret is not set");
  }
  if (!process.env.DA_ELASTIC_URL) {
    throw new Error("Elastic URL is not set");
  }
  if (!process.env.DA_USER_ACTIVITY_ALIAS) {
    throw new Error("User activity alias is not set");
  }
  if (!process.env.DA_EVENTS_ALIAS) {
    throw new Error("User events alias is not set");
  }
  if (!process.env.DA_ALERTS_ALIAS) {
    throw new Error("User alerts alias is not set");
  }
  if (!process.env.DA_INFERENCES_ALIAS) {
    throw new Error("User inferences alias is not set");
  }
  if (!process.env.DA_USER_ACTIVITY_ALIAS) {
    throw new Error("User activity alias is not set");
  }
  if (!process.env.DA_SENDGRID_API_KEY) {
    throw new Error("SendGrid API key is not set");
  }
  return true;
}
