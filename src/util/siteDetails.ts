import type { Logger } from "winston";

import { type SiteDetailsUpdateDto, type SiteMetaDetails, siteMetaDetails } from "../db/schemas/sites";
import { convertCase } from "./cases";

export const extractSiteDetailsMeta = (meta: Record<string, unknown> | null | undefined, logger: Logger): SiteMetaDetails => {
  const details = (meta as { site_details?: unknown } | null)?.site_details ?? {};

  const parsed = siteMetaDetails.safeParse(convertCase(details, true));
  if (!parsed.success) {
    logger.warn("Malformed site_details meta, falling back to empty details:", parsed.error.issues);
    return {};
  }

  return parsed.data;
};

export const buildSiteDetailsMeta = (data: SiteDetailsUpdateDto) => ({
  site_details: convertCase(siteMetaDetails.parse(data), false),
});
