import { z } from "zod";

export const safeHtmlString = (maxLength?: number) => {
  const base = z.string().trim().min(1);
  const bounded = maxLength == null ? base : base.max(maxLength);
  return bounded.transform(value => Bun.escapeHTML(value));
};
