import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { type TextChange, textChange, textChanges } from "./textDiff";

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

describe("textChanges", () => {
  it("leaves alone the lines between two changes", () => {
    expect(textChanges("top\nmiddle\nbottom", "TOP\nmiddle\nBOTTOM")).toEqual([
      { from: 0, to: 3, insert: "TOP" },
      { from: 11, to: 17, insert: "BOTTOM" },
    ]);
  });

  it("keeps most lines in place when one has moved past them", () => {
    expect(textChanges("a\nb\nc\nd\n", "d\na\nb\nc\n")).toEqual([
      { from: 0, to: 0, insert: "d\n" },
      { from: 6, to: 8, insert: "" },
    ]);
  });

  it("makes one text of the other, and parts no character", () => {
    const applied = (before: string, changes: TextChange[]): string =>
      changes.reduceRight((text, { from, to, insert }) => text.slice(0, from) + insert + text.slice(to), before);
    fc.assert(
      fc.property(parts, parts, (before, after) => {
        const changes = textChanges(before, after);
        expect(applied(before, changes)).toBe(after);
        const pieces = changes.flatMap(({ from, to, insert }) => [before.slice(0, from), before.slice(from, to), before.slice(to), insert]);
        expect(pieces.filter(Boolean).every(isWhole)).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });
});
