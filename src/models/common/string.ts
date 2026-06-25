import { z } from "zod";

export const boundedString = (maxLength?: number) => {
  const base = z.string().trim().min(1);
  return maxLength == null ? base : base.max(maxLength);
};
