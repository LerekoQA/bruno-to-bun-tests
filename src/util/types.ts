import { z } from "zod";

// String boolean type validator for query params
// An empty string is considered true, so a query param without a value is considered true
// e.g. "?verbose" is equivalent to "?verbose=true" or "?verbose=1"
export const zQueryBool = z.preprocess(val => {
  if (typeof val !== "string") {
    return val;
  }
  const lower = val.toLowerCase();
  const truthyValues = ["1", "true", "on", "yes", "y", ""];
  const falsyValues = ["0", "false", "off", "no", "n"];
  if (truthyValues.includes(lower)) {
    return true;
  }
  if (falsyValues.includes(lower)) {
    return false;
  }
  return val;
}, z.boolean());

// Our ID types are positive integers
export const zQueryId = z.coerce.number().positive().int();
