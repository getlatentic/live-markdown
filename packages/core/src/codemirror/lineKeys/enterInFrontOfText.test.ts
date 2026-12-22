// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { CARET, pressing } from "./drive";

/** `doc` with the caret moved from where it stands to where the line's text starts. */
const atTextStart = (doc: string, textStart: number) => {
  const plain = doc.replace(CARET, "");
  return plain.slice(0, textStart) + CARET + plain.slice(textStart);
};

describe("Enter in front of a line's text", () => {
  it.each([
    ["a quote", "‸> a", 2],
    ["a nested quote", "‸> > a", 4],
    ["between a nested quote's marks", ">‸ > a", 4],
    ["a bullet", "‸- a", 2],
    ["a numbered item", "x\n\n‸1. a", 6],
    ["a task", "‸- [ ] a", 6],
    ["a quoted item", "‸> - a", 4],
    ["a nested item's indent", "- a\n‸  - b", 8],
    ["a heading", "‸## h", 3],
    ["a quoted code line", "> ```\n‸> code\n> ```", 8],
    ["a quoted indented code line", ">\n‸>     code", 4],
  ])("on %s acts as at the text's start", (_name, doc, textStart) => {
    expect(pressing(doc, "Enter")).toBe(pressing(atTextStart(doc, textStart), "Enter"));
  });

  it("keeps a quote's marks once on each line", () => {
    expect(pressing("‸> a", "Enter")).toBe(">\n> ‸a");
  });
});
