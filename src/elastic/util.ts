import { format } from "date-fns";

export function getIndexName(alias: string, date?: Date) {
  const suffix = format(date ?? new Date(), "yyyy-M");
  return `${alias}_${suffix}`;
}
