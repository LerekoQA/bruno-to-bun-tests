import "hono";

// Extend existing ContextVariableMap definition
declare module "hono" {
  interface ContextVariableMap {
    logContext: Record<string, unknown>;
  }
}

declare module "bun" {
  interface Env {
    // API
    DA_API_BASE_PATH?: string;
    DA_API_PORT?: string;
    DA_JWT_SECRET_KEY: string;

    DA_ENVIRONMENT?: string;

    // Postgres
    DA_DB_CONNECTION_STRING: string;
    DA_TIMESCALE_DB_CONNECTION_STRING: string;
    DA_TIMESCALE_EVENT_COUNT_CAP?: string;
    DA_ESCALATED_LOOKBACK_DAYS?: string;
    DA_UNREVIEWED_LOOKBACK_HOURS?: string;
    DA_DEBUG_SQL?: string;

    // SceneIQ: "true" serves a static mock job-card list from /sceneiq/job-cards instead of the DB.
    DA_SCENEIQ_MOCK_DATA?: string;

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
    DA_VIDEOS_ALIAS: string;

    // VMS Auth
    DA_VMS_ACCESS_TOKEN_EXPIRY_SECS?: string;
    DA_VMS_REFRESH_TOKEN_EXPIRY_SECS?: string;
    // Workers verifying legacy sha512_crypt hashes off the main thread.
    DA_SHA512_POOL_SIZE?: string;

    // Live streaming (mediamtx RTSP->HLS proxy)
    DA_STREAMING_SERVER_URL?: string;
    DA_STREAMING_JWT_SECRET?: string;

    // Primary alert S3
    DA_S3_ALERT_URL: string;
    DA_S3_ALERT_BUCKET: string;
    DA_S3_ALERT_KEY: string;
    DA_S3_ALERT_SECRET: string;
    DA_S3_ALERT_REGION?: string;

    // Secondary alert S3
    DA_S3_ALERT_URL_SECONDARY?: string;
    DA_S3_ALERT_KEY_SECONDARY?: string;
    DA_S3_ALERT_SECRET_SECONDARY?: string;
    DA_S3_ALERT_BUCKET_SECONDARY?: string;
    DA_S3_ALERT_REGION_SECONDARY?: string;

    // Inference Images
    DA_MANAGEMENT_SERVER_URL: string;
    DA_INFERENCE_IMAGE_JWT_SECRET: string;
    DA_INFERENCE_IMAGE_CACHE_TTL?: string;

    DA_SENDGRID_API_KEY: string;
    DA_LOG_LEVEL?: string;

    // NoIP Config
    DA_NOIP_API_KEY: string;
    DA_NOIP_API_BASE_URL: string;
    DA_NOIP_DDNS_URL: string;

    DA_ENCRYPTION_KEY: string;

    // Secret manager (shared across secrets that opt in)
    DA_SECRET_MANAGER_SOURCE?: string; // e.g. "gcp:<project_id>"

    // Aura
    DA_AURA_PANIC_BASE_URL?: string;
    DA_AURA_ENCRYPTION_KEY?: string;
    DA_AURA_ENCRYPTION_KEY_SECRET_NAME?: string;

    // Dolynk
    DA_DOLYNK_ENCRYPTION_KEY?: string;
    DA_DOLYNK_ENCRYPTION_KEY_SECRET_NAME?: string;

    // Telegram
    DA_TELEGRAM_API_BASE_URL?: string;
    DA_TELEGRAM_ENCRYPTION_KEY?: string;
    DA_TELEGRAM_ENCRYPTION_KEY_SECRET_NAME?: string;

    // Account keyholder (passcode / duress passcode)
    DA_ACCOUNT_KEYHOLDER_ENCRYPTION_KEY?: string;
    DA_ACCOUNT_KEYHOLDER_ENCRYPTION_KEY_SECRET_NAME?: string;

    // Nx Witness cloud (cdb OAuth)
    DA_NX_CLOUD_URL?: string;
    DA_NX_ENCRYPTION_KEY?: string;
    DA_NX_ENCRYPTION_KEY_SECRET_NAME?: string;

    // DeepAPI
    DA_DEEPAPI_BASE_URL?: string;
    DA_DEEPAPI_TOKEN?: string;

    // Internal API
    DA_INTERNAL_API_URL?: string;
    DA_INTERNAL_API_KEY?: string;

    // Alert export Redis queues (legacy parity)
    DA_REDIS_ALERT_EMAIL_EXPORT_QUEUE?: string;
    DA_REDIS_ALERT_TELEGRAM_EXPORT_QUEUE?: string;
  }
}
