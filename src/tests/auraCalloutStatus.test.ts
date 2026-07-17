import { describe, expect, test } from "bun:test";

import { AuraCalloutStatus, auraStatusReviewLog } from "../aura/calloutStatus";

describe("auraStatusReviewLog", () => {
  test("renders a known status with the callout tag", () => {
    expect(auraStatusReviewLog("90438", AuraCalloutStatus.ResponderDispatched)).toBe("Responder dispatched for AURA callout (#90438).");
    expect(auraStatusReviewLog("90438", AuraCalloutStatus.Closed)).toBe("AURA callout (#90438) closed.");
  });

  test("falls back to an old -> new line for an unknown status", () => {
    expect(auraStatusReviewLog("90438", "Responder En Route", "created")).toBe(
      "AURA callout (#90438) status: created -> Responder En Route.",
    );
  });
});
