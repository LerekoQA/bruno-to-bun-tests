import type { ModelId } from "../models/common/modelId";

/**
 * Calculates the orgTree for a new organization based on its parent's orgTree
 * @param parentOrgTree - The parent organization's orgTree array
 * @param newOrgId - The ID of the new organization being created
 * @returns The calculated orgTree for the new organization, padded with nulls to 15 entries
 */
export function calculateOrgTree(parentOrgTree: (number | null)[], newOrgId: ModelId) {
  // Take parent's orgTree, filter out any null values, and add the new org ID
  const validIds = [...parentOrgTree.filter(id => Number.isFinite(id)), newOrgId];

  // Pad with nulls to maintain consistent length of 15 entries
  const paddedTree = [...validIds];
  while (paddedTree.length < 15) {
    paddedTree.push(null);
  }

  return paddedTree;
}
