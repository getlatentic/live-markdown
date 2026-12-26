// @vitest-environment jsdom
// Tab and Shift-Tab on an item in a quote written without the space after
// `>`. That space is the mark's own and not content (CommonMark 5.1), so a
// marker that moves from no space after `>` to some, or back, moves the
// content column of the quote's other lines by one column less than the
// marker moves. The item's further lines move with its text, and keep to
// it as the spaced quote's do.
import { describe, expect, it } from "vitest";

import { read } from "../lineKeys/reading";
import { check } from "../lineKeys/readingCases";

/** What Tab (or Shift-Tab) leaves, and whether CommonMark reads the
 *  `further` lines, from 1, in the item on `markerLine`. */
function pressed(doc: string, shift: boolean, markerLine: number, further: number[]) {
  const { after, violations } = check(doc, { key: "Tab", shift });
  const lines = read(after.replace(/[‸«»]/g, "")).lines;
  const itemPath = lines[markerLine - 1].path;
  const inItem = further.every((n) => lines[n - 1].leaf === "paragraph" && itemPath.every((part, i) => lines[n - 1].path[i] === part));
  return { after, violations, inItem };
}

describe("Tab on an item in a quote written without a space after its mark", () => {
  it.each([
    ["an ordered item", ">1. a\n>2. ‸b\n>    x", ">1. a\n>    1. ‸b\n>       x"],
    ["a bullet", ">- a\n>- ‸b\n>   x", ">- a\n>   - ‸b\n>     x"],
    ["the same item in a quote written with the space", "> 1. a\n> 2. ‸b\n>    x", "> 1. a\n>    1. ‸b\n>       x"],
    ["the same bullet in a quote written with the space", "> - a\n> - ‸b\n>   x", "> - a\n>   - ‸b\n>     x"],
    ["an item with a sub-item and its line", ">1. a\n>2. ‸b\n>    - c\n>      y", ">1. a\n>    1. ‸b\n>       - c\n>         y"],
    ["several items", ">1. a\n>2. «b\n>    x\n>3. c»\n>    y", ">1. a\n>    1. «b\n>       x\n>    2. c»\n>       y"],
  ])("moves the further lines of %s with its text", (_name, doc, expected) => {
    const result = pressed(doc, false, 2, [3]);
    expect(result.after).toBe(expected);
    expect(result.violations).toEqual([]);
    expect(result.inItem).toBe(true);
  });
});

describe("Shift-Tab on an item in a quote written without a space after its mark", () => {
  it.each([
    ["an ordered item", ">1. a\n>    1. z\n>    2. ‸b\n>       x", ">1. a\n>    1. z\n> 2. ‸b\n>    x"],
    ["an item with a sub-item", ">1. a\n>    1. z\n>    2. ‸b\n>       - c\n>         y", ">1. a\n>    1. z\n> 2. ‸b\n>    - c\n>      y"],
    ["a bullet", ">- a\n>  - z\n>  - ‸b\n>    x", ">- a\n>  - z\n> - ‸b\n>   x"],
    ["the same item in a quote written with the space", "> 1. a\n>    1. z\n>    2. ‸b\n>       x", "> 1. a\n>    1. z\n> 2. ‸b\n>    x"],
  ])("moves the further lines of %s with its text", (_name, doc, expected) => {
    const result = pressed(doc, true, 3, [4]);
    expect(result.after).toBe(expected);
    expect(result.violations).toEqual([]);
    expect(result.inItem).toBe(true);
  });
});
