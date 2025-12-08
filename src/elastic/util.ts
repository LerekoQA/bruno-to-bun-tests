export function getIndexName(alias: string, date?: Date) {
  // Get index suffix in form YYYY-MM by taking a substring of ISO format (YYYY-MM-DDTHH:mm:ss.sssZ)
  const suffix = (date ?? new Date()).toISOString().slice(0, 7);
  return `${alias}_${suffix}`;
}
