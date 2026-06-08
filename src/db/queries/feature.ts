import { and, eq, inArray, isNull, or } from "drizzle-orm";

import type { ModelId } from "../../models/common/modelId";
import type { FeatureFlag } from "../../models/feature";
import { checkCacheOrQuery, DEFAULT_CACHE_PREFIX } from "../../util/cache";
import { logger as baseLogger } from "../../util/logger";
import { db } from "../index";
import { feature } from "../schemas/feature";
import { featureRestriction } from "../schemas/featureRestriction";
import { orgAncestryScope } from "../utils";

const logger = baseLogger.child({ label: "FEATURE-MANAGER" });

/**
 * Returns the feature names enabled for an org: every unrestricted feature,
 * plus features granted via an org-level `feature_restriction` on the org
 * itself, any ancestor, or the root org. User-scoped restriction rows
 * (`user_id` set) are ignored — this is purely an org-level check.
 *
 * Mirrors the org branch of the Python `FeatureManager.get_org_features`, but
 * ignores product/billing-rate and per-user sources. Cached under
 * `management-rest-v2:feature:org:<orgId>` with the default 5-minute TTL.
 */
export async function getOrgFeatures(orgId: ModelId): Promise<string[]> {
  const cacheKey = `${DEFAULT_CACHE_PREFIX}:feature:org:${orgId}`;

  return checkCacheOrQuery(cacheKey, async () => {
    const rows = await db
      .select({ name: feature.name })
      .from(feature)
      .where(
        or(
          eq(feature.unrestricted, true),
          inArray(
            feature.id,
            db
              .select({ id: featureRestriction.featureId })
              .from(featureRestriction)
              .where(and(isNull(featureRestriction.userId), orgAncestryScope(featureRestriction.orgId, orgId))),
          ),
        ),
      );

    return rows.map(r => r.name);
  });
}

/**
 * Returns whether a feature flag is enabled for an org. Fails safe: any
 * DB/cache error is logged and treated as "disabled", so callers fall back to
 * existing behaviour rather than surfacing an error.
 */
export async function orgHasFeature(orgId: ModelId, flag: FeatureFlag): Promise<boolean> {
  try {
    const orgFeatures = await getOrgFeatures(orgId);
    return orgFeatures.includes(flag);
  } catch (error) {
    logger.error(`Failed to resolve feature "${flag}" for org ${orgId}, defaulting to disabled:`, error);
    return false;
  }
}
