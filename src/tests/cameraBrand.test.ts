import { describe, expect, test } from "bun:test";

import { CameraBrand, CameraBrandSchema } from "../models/camera/brand";

describe("CameraBrandSchema", () => {
  test("resolves uniview-nvr to uniview", () => {
    expect(CameraBrandSchema.parse("uniview-nvr")).toBe(CameraBrand.Uniview);
  });

  test("resolves uniview-camera to uniview", () => {
    expect(CameraBrandSchema.parse("uniview-camera")).toBe(CameraBrand.Uniview);
  });

  test("passes plain brand values through", () => {
    expect(CameraBrandSchema.parse("uniview")).toBe(CameraBrand.Uniview);
    expect(CameraBrandSchema.parse("hikvision")).toBe(CameraBrand.Hikvision);
  });

  test("rejects unknown brands", () => {
    expect(CameraBrandSchema.safeParse("bosch").success).toBe(false);
  });
});
