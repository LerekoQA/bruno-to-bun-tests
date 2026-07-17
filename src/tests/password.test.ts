import { describe, expect, test } from "bun:test";

import { sanitizeUrl } from "../util/password";

describe("sanitizeUrl", () => {
  test("should sanitize URL with password", () => {
    const url = "postgresql://user:secretpassword@localhost:5432/database";
    const sanitized = sanitizeUrl(url);
    expect(sanitized).toBe("postgresql://user:****@localhost:5432/database");
  });

  test("should return URL unchanged when no password exists", () => {
    const url = "postgresql://user@localhost:5432/database";
    const sanitized = sanitizeUrl(url);
    expect(sanitized).toBe(url);
  });

  test("should handle URL with empty password", () => {
    const url = "postgresql://user:@localhost:5432/database";
    const sanitized = sanitizeUrl(url);
    expect(sanitized).toBe(url);
  });

  test("should sanitize HTTP URL with password", () => {
    const url = "http://admin:password123@example.com:9200";
    const sanitized = sanitizeUrl(url);
    expect(sanitized).toBe("http://admin:****@example.com:9200");
  });

  test("should sanitize HTTPS URL with password", () => {
    const url = "https://user:mypassword@api.example.com/path";
    const sanitized = sanitizeUrl(url);
    expect(sanitized).toBe("https://user:****@api.example.com/path");
  });

  test("should handle URL with special characters in password", () => {
    const url = "postgresql://user:p%40ssw0rd%21%23%24%25@localhost:5432/db";
    const sanitized = sanitizeUrl(url);
    expect(sanitized).toBe("postgresql://user:****@localhost:5432/db");
  });

  test("should handle URL with query parameters", () => {
    const url = "postgresql://user:secret@localhost:5432/db?sslmode=require";
    const sanitized = sanitizeUrl(url);
    expect(sanitized).toBe("postgresql://user:****@localhost:5432/db?sslmode=require");
  });

  test("should handle URL without credentials", () => {
    const url = "http://localhost:9200";
    const sanitized = sanitizeUrl(url);
    expect(sanitized).toBe(url);
  });
});
