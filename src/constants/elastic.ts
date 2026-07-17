// Server-side append avoids the read-modify-write race where concurrent writers lose log entries.
export const APPEND_REVIEW_LOG_PAINLESS =
  "if (ctx._source.review_logs == null) { ctx._source.review_logs = []; } ctx._source.review_logs.add(params.entry); ";

export const VMS_SYSTEM_NAME = "command";
