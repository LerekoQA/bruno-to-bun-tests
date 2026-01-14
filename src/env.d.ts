declare module "bun" {
  interface Env {
    // API
    DA_API_BASE_PATH?: string;
    DA_API_PORT?: string;
    DA_JWT_SECRET_KEY: string;

    // Postgres
    DA_DB_CONNECTION_STRING: string;
    DA_DEBUG_SQL?: string;

    // Redis
    DA_REDIS_CONNECTION_STRING?: string;
    DA_REDIS_HOST?: string;
    DA_REDIS_PORT?: string;

    // Elastic
    DA_ELASTIC_URL: string;
    DA_ELASTIC_USER?: string;
    DA_ELASTIC_PASS?: string;
    DA_ELASTIC_API_KEY?: string;
    DA_USER_ACTIVITY_ALIAS: string;
    DA_EVENTS_ALIAS: string;
    DA_ALERTS_ALIAS: string;
    DA_INFERENCES_ALIAS: string;

    // S3
    DA_S3_ALERT_URL: string;
    DA_S3_ALERT_BUCKET: string;
    DA_S3_ALERT_KEY: string;
    DA_S3_ALERT_SECRET: string;
    DA_S3_ALERT_REGION?: string;

    // Inference Images
    DA_MANAGEMENT_SERVER_URL: string;
    DA_INFERENCE_IMAGE_JWT_SECRET: string;
    DA_INFERENCE_IMAGE_CACHE_TTL?: string;
  }
}
