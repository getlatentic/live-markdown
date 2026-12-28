import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { textChange } from "./textDiff";

const parts = fc.array(fc.constantFrom("a", "b", "\n", "ẹ́", "😀", "😁", "é"), { maxLength: 8 }).map((found) => found.join(""));
const isWhole = (text: string): boolean => encodeURIComponent(text) !== "";

describe("textChange", () => {
  it("is null for one and the same text", () => {
    expect(textChange("a😀", "a😀")).toBeNull();
  });

  it("is only what differs", () => {
    expect(textChange("one two three", "one 2 three")).toEqual({ from: 4, to: 7, insert: "2" });
  });

  it("makes one text of the other, and parts no character", () => {
    fc.assert(
      fc.property(parts, parts, (before, after) => {
        const change = textChange(before, after);
        if (!change) {
          expect(before).toBe(after);
          return;
        }
        const { from, to, insert } = change;
        expect(before.slice(0, from) + insert + before.slice(to)).toBe(after);
        // encodeURIComponent throws at half a character.
        expect([before.slice(0, from), before.slice(from, to), before.slice(to), insert].filter(Boolean).every(isWhole)).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });
});
