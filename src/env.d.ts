declare module "bun" {
  interface Env {
    DA_DB_CONNECTION_STRING: string;
    DA_JWT_SECRET_KEY: string;
    DA_REDIS_HOST?: string;
    DA_REDIS_PORT?: string;
    DA_REDIS_SINGLE_NODE?: string;
    DA_API_BASE_PATH?: string;
    DA_API_PORT?: string;
    DA_DEBUG_SQL?: string;
  }
}
