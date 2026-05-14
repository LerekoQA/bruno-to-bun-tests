// Sanitize a site name into a valid DNS hostname label:
// - Trim whitespace and lowercase
// - Strip invalid characters (keep alphanumeric, spaces, underscores, dots, hyphens)
// - Normalize separators to single hyphens
// - Remove leading/trailing hyphens
// - Truncate to 63 chars (max DNS label length) without leaving a trailing hyphen

export function deriveHostnameFromSiteName(siteName: string): string {
  return siteName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9 _.-]/g, "")
    .replace(/[ _.-]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 63)
    .replace(/-+$/, "");
}
