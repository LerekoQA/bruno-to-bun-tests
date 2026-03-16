import { describe, expect, test } from "bun:test";

import { verifyPassword } from "../util/verifyPassword";

describe("verifyPassword", () => {
  test("should route $6$ hashes to sha512_crypt", async () => {
    const hash = "$6$saltstring$svn8UoSVapNtMuq1ukKS4tPQd8iKwSMHWjl/O817G3uBnIFNjnQJuesI68u4OTLiBFdcbYEdFCoEOfaS35inz1";
    expect(await verifyPassword("Hello world!", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  test("should route $2b$ hashes to bcrypt", async () => {
    const hash = await Bun.password.hash("testpassword", { algorithm: "bcrypt" });
    expect(await verifyPassword("testpassword", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  test("should return false for unknown hash prefix", async () => {
    expect(await verifyPassword("password", "$unknown$salt$hash")).toBe(false);
  });

  test("should return false for empty hash", async () => {
    expect(await verifyPassword("password", "")).toBe(false);
  });
});
