import { describe, expect, test } from "bun:test";

import { toSnakeCase } from "../util/cases";

describe("toSnakeCase", () => {
  test("should convert camelCase to snake_case", () => {
    expect(toSnakeCase("userName")).toBe("user_name");
    expect(toSnakeCase("firstName")).toBe("first_name");
  });

  test("should handle words ending in numbers", () => {
    expect(toSnakeCase("s3Bucket")).toBe("s3_bucket");
    expect(toSnakeCase("ec2Instance")).toBe("ec2_instance");
    expect(toSnakeCase("ipv4Address")).toBe("ipv4_address");
  });

  test("should handle already lowercase strings", () => {
    expect(toSnakeCase("lowercase")).toBe("lowercase");
    expect(toSnakeCase("alllowercase")).toBe("alllowercase");
  });

  test("should handle strings with consecutive capital letters", () => {
    expect(toSnakeCase("HTTPSConnection")).toBe("https_connection");
    expect(toSnakeCase("XMLParser")).toBe("xml_parser");
    expect(toSnakeCase("parseHTMLString")).toBe("parse_html_string");
  });
});
