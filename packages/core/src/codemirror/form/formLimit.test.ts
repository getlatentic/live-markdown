import { describe, expect, it } from "vitest";

import { countOf, limitText, typedMost } from "./formLimit";

describe("the limit of an answer", () => {
  it("counts words between spaces and lines", () => {
    expect(countOf("", "words")).toBe(0);
    expect(countOf("  one two\n\nwell-known  ", "words")).toBe(3);
  });

  it("counts a letter with its tone marks as one", () => {
    expect(countOf("ọ̀rọ̀".normalize("NFD"), "characters")).toBe(3);
    expect(countOf("a b\n🙂", "characters")).toBe(5);
  });

  it("says how much is over", () => {
    expect(limitText({ most: 2, unit: "words" }, "a b")).toEqual({ text: "2 / 2 words", isOver: false });
    expect(limitText({ most: 1, unit: "words" }, "a b c")).toEqual({ text: "3 / 1 word, 2 over", isOver: true });
    expect(limitText({ most: 1500, unit: "characters" }, "").text).toBe("0 / 1,500 characters");
  });

  it("takes a number that is typed, and none for anything else", () => {
    expect(["200", "1,500", "0", "", "abc", "99999999"].map(typedMost)).toEqual([200, 1500, null, null, null, 999_999]);
  });
});
