import { describe, expect, test } from "bun:test";

import { attachAlertImageUrls } from "../util/alertImageUrls";

type Row = { id: string; siteId: number; filePath: string | null; vaFilename: string | null; s3Bucket: string | null };

const row = (overrides: Partial<Row> = {}): Row => ({
  id: "a1",
  siteId: 3,
  filePath: "p",
  vaFilename: "v",
  s3Bucket: "b",
  ...overrides,
});

describe("attachAlertImageUrls", () => {
  test("degrades thumbnailUrl to null when signing throws, without rejecting (BAC-212)", async () => {
    const failingSigner = async () => {
      throw new Error("signing boom");
    };
    const [out] = await attachAlertImageUrls([row()], failingSigner);
    if (!out) {
      throw new Error("expected a result row");
    }

    expect(out.thumbnailUrl).toBeNull();
    // raw storage fields are dropped and identity is preserved
    expect("filePath" in out).toBe(false);
    expect(out.id).toBe("a1");
  });

  test("uses the signed thumbnail URL on success", async () => {
    const signer = async () => "/api/v2.0/vms/alerts/thumbnail?token=tok";
    const [out] = await attachAlertImageUrls([row()], signer);
    if (!out) {
      throw new Error("expected a result row");
    }

    expect(out.thumbnailUrl).toBe("/api/v2.0/vms/alerts/thumbnail?token=tok");
  });

  test("skips signing and returns null URLs when storage fields are missing", async () => {
    let called = 0;
    const signer = async () => {
      called++;
      return "x";
    };
    const [out] = await attachAlertImageUrls([row({ filePath: null })], signer);
    if (!out) {
      throw new Error("expected a result row");
    }

    expect(out.thumbnailUrl).toBeNull();
    expect(out.imageUrl).toBeNull();
    expect(called).toBe(0);
  });
});
