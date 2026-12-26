// @vitest-environment jsdom
/** Backspace held in an item with no text: each press does something that
 *  shows, whatever the item is nested in. */

import { expect, it } from "vitest";

import { marked, mount, press, unmount } from "./drive";

/** What each of `count` presses leaves. */
function presses(note: string, count: number): string[] {
  const view = mount(note);
  const left = Array.from({ length: count }, () => (press(view, "Backspace"), marked(view)));
  unmount(view);
  return left;
}

it.each([
  ["1. b\n   1. y\n   2. ", "   "],
  ["2. b\n\n   3. y\n   4. two\n   5. ", "   "],
  ["9. b\n10. c\n    1. y\n    2. ", "    "],
  ["- b\n  - y\n  - ", "  "],
  ["- a\n  - b\n    - c\n    - ", "    "],
  ["- b\n  - [ ] y\n  - [ ] ", "  "],
])("takes the marker of %j, then its indent, then the line", (note, indent) => {
  const above = note.slice(0, note.lastIndexOf("\n"));
  expect(presses(`${note}‸`, 3)).toEqual([`${above}\n${indent}‸`, `${above}\n‸`, `${above}‸`]);
});

it("does so in a quote", () => {
  expect(presses("> - b\n>   - y\n>   - ‸", 2)).toEqual(["> - b\n>   - y\n>   ‸", "> - b\n>   - y\n> ‸"]);
});

it("takes spaces typed past the item's text one at a time", () => {
  expect(presses("- b\n    ‸", 3)).toEqual(["- b\n   ‸", "- b\n  ‸", "- b\n‸"]);
});
