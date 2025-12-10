import type { ValidatedContext } from "../middleware/decodeUser";
import type { ModelId } from "../models/common/modelId";

export const ROOT_ORG_ID: ModelId = 1;

/**
 * Updates the `passedResourceCheck` flag in the Hono context if it hasn't already been set to `false`.
 * This is to ensure that if any resource check fails, the flag is set to `false`.
 *
 * @param ctx the validated context
 * @param value the boolean value to set the flag to
 * @returns the updated value of the `passedResourceCheck` flag
 */
export function updateResourceCheckFlag(ctx: ValidatedContext, value: boolean) {
  if (ctx.var.passedResourceCheck !== false) {
    ctx.set("passedResourceCheck", value);
  }
  return ctx.var.passedResourceCheck ?? value;
}
