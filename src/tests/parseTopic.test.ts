import { describe, expect, test } from "bun:test";

import { TopicKind } from "../models/realtime/topic.model";
import { parseTopic } from "../realtime/topics";

describe("parseTopic", () => {
  describe("valid site topics", () => {
    test("parses a well-formed site topic", () => {
      expect(parseTopic("site:123")).toEqual({ kind: TopicKind.Site, id: 123 });
    });

    test("returns id as a real number, not the split string", () => {
      const parsed = parseTopic("site:123");

      expect(parsed).not.toBeNull();
      expect(parsed?.id).toBe(123);
      expect(typeof parsed?.id).toBe("number");
      expect(parsed?.id).not.toBe("123");
    });
  });

  describe("invalid topics return null", () => {
    test.each([
      ["empty string", ""],
      ["kind only, no colon", "site"],
      ["kind only, no id", "site:"],
      ["non-numeric id", "site:abc"],
      ["zero id (ModelId must be positive)", "site:0"],
      ["negative id", "site:-1"],
      ["decimal id (ModelId must be int)", "site:1.5"],
      ["unknown kind", "org:1"],
      ["extra colon segment / colon in id", "site:1:2"],
      ["leading whitespace", " site:1"],
      ["trailing whitespace", "site:1 "],
    ])("rejects %s", (_label, input) => {
      expect(parseTopic(input)).toBeNull();
    });
  });
});
