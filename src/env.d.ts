declare module "bun" {
  interface Env {
    DA_DB_CONNECTION_STRING: string;
    DA_JWT_SECRET_KEY: string;
  }
}
