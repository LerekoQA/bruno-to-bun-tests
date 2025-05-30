import type { ModelId } from "../models/common/modelId";

/**
 * Calculates the orgTree for a new organization based on its parent's orgTree
 * @param parentOrgTree - The parent organization's orgTree array
 * @param newOrgId - The ID of the new organization being created
 * @returns The calculated orgTree for the new organization
 */
export function calculateOrgTree(parentOrgTree: number[], newOrgId: ModelId): number[] {
  // Take parent's orgTree, filter out any null values, and add the new org ID
  return [...parentOrgTree.filter(id => id !== null), newOrgId];
}
