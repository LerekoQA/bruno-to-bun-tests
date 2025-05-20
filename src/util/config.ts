export function checkConfig() {
  if (!process.env.DA_DB_CONNECTION_STRING) {
    throw new Error("Database connection string is not set");
  }

  return true;
}
