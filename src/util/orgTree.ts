import type { ModelId } from "../models/common/modelId";

// Calculates the orgTree for a new organisation based on its parent's orgTree. Adds the new org ID to the end and pads with nulls
export function calculateOrgTree(parentOrgTree: number[], newOrgId: ModelId) {
  // Take parent's orgTree, filter out any null values, and add the new org ID
  const validIds = [...parentOrgTree.filter(id => Number.isFinite(id)), newOrgId];

  // Pad with nulls to maintain consistent length of 15 entries
  const paddedTree: Array<number | null> = [...validIds];
  while (paddedTree.length < 15) {
    paddedTree.push(null);
  }

  return paddedTree;
}

// Checks to see if the parentOrgId is the second to last element in the orgTree
export function isParentOrg(parentOrgId: ModelId, orgTree: number[]) {
  // Child orgs have an orgTree of at least length 2
  if (orgTree.length < 2) {
    return false;
  }

  // Last element of orgTree is the orgId of the organisation itself, second to last is the parent
  return orgTree.lastIndexOf(parentOrgId) === orgTree.length - 2;
}
