import { beforeAll, describe, expect, test } from "bun:test";

import { verify } from "hono/jwt";

import { buildAlertThumbnailUrl, resolveThumbnailFilename } from "../util/alertThumbnailToken";

const SECRET = "test-thumbnail-secret";

const paramsOf = (url: string) => new URLSearchParams(url.split("?")[1]);

beforeAll(() => {
  process.env.DA_INFERENCE_IMAGE_JWT_SECRET = SECRET;
});

describe("buildAlertThumbnailUrl", () => {
  test("signs the directory and carries the filename as a query param", async () => {
    const url = await buildAlertThumbnailUrl("to_view/CAM-1/20260727", "with space&amp.jpg", "alert-images");
    const params = paramsOf(url);

    expect(params.get("f")).toBe("with space&amp.jpg");
    const token = params.get("token");
    if (!token) {
      throw new Error("expected a token param");
    }
    const payload = await verify(token, SECRET, "HS256");
    expect(payload.file_path).toBe("to_view/CAM-1/20260727");
    expect(payload.s3_bucket).toBe("alert-images");
    expect(payload.va_filename).toBeUndefined();
    expect(typeof payload.exp).toBe("number");
  });

  test("re-signs when the secret changes instead of using a stale cached key", async () => {
    process.env.DA_INFERENCE_IMAGE_JWT_SECRET = "rotated-secret";
    try {
      const url = await buildAlertThumbnailUrl("to_view/CAM-9/20260727", "x.jpg", "alert-images");
      const token = paramsOf(url).get("token");
      if (!token) {
        throw new Error("expected a token param");
      }
      const payload = await verify(token, "rotated-secret", "HS256");
      expect(payload.file_path).toBe("to_view/CAM-9/20260727");
    } finally {
      process.env.DA_INFERENCE_IMAGE_JWT_SECRET = SECRET;
    }
  });

  test("alerts in the same directory share one token", async () => {
    const a = await buildAlertThumbnailUrl("to_view/CAM-1/20260727", "one.jpg", "alert-images");
    const b = await buildAlertThumbnailUrl("to_view/CAM-1/20260727", "two.jpg", "alert-images");
    const c = await buildAlertThumbnailUrl("to_view/CAM-2/20260727", "one.jpg", "alert-images");

    expect(paramsOf(a).get("token")).toBe(paramsOf(b).get("token"));
    expect(paramsOf(a).get("token")).not.toBe(paramsOf(c).get("token"));
  });
});

describe("resolveThumbnailFilename", () => {
  const dirPayload = { file_path: "to_view/CAM-1/20260727", s3_bucket: "alert-images" };

  test("a signed va_filename wins over f", () => {
    expect(resolveThumbnailFilename({ ...dirPayload, va_filename: "signed.jpg" }, "other.jpg")).toBe("signed.jpg");
  });

  test("directory tokens use f when it is safe", () => {
    expect(resolveThumbnailFilename(dirPayload, "CAM-1_20260727_072241.000000_Htap956qaePjauab_0_0_va.jpg")).toBe(
      "CAM-1_20260727_072241.000000_Htap956qaePjauab_0_0_va.jpg",
    );
  });

  test("rejects missing, empty, traversal, and separator-carrying filenames", () => {
    for (const bad of [undefined, "", ".", "..", "a/b.jpg", "a\\b.jpg", "../secret.jpg"]) {
      expect(resolveThumbnailFilename(dirPayload, bad)).toBeNull();
    }
  });
});
