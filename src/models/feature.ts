// Known feature-flag names, kept in sync with the `feature.name` column.
// Use these instead of string literals at call sites.
export enum FeatureFlag {
  // Route read queries to TimescaleDB instead of Elasticsearch (DA-4493).
  TimescaleQueries = "TimescaleQueries",
}

// DataSource is used to indicate the source of data for a query.
// TODO: Remove TimescaleTodo once TimescaleQueries is implemented.
export enum DataSource {
  Timescale = "timescale",
  TimescaleTodo = "timescale-todo",
  Elasticsearch = "elastic",
}
