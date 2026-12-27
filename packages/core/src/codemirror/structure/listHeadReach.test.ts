// @vitest-environment jsdom
// A key on the first lines of a long list reads as much whatever the list's
// length, where the numbers after it stay: the tree's own bookkeeping for the
// edit stops at the first items, as it does for a key further down.
import { forceParsing, syntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";

import { measureReads, readsAsMuch } from "../core/workCounters";
import { mount, press, type, unmount } from "../lineKeys/drive";

function readsOfKey(doc: string, key: string): ReturnType<typeof measureReads> {
  const view = mount(doc);
  try {
    forceParsing(view, view.state.doc.length, 1e9);
    if (syntaxTree(view.state).length < view.state.doc.length) throw new Error("the tree does not cover the document");
    return measureReads(() => void (key.length === 1 ? type(view, key) : press(view, key)));
  } finally {
    unmount(view);
  }
}

/** The items after the first, numbered by `mark` and as wide at every length. */
const rest = (count: number, mark: (i: number) => string) => Array.from({ length: count }, (_, i) => `${mark(i)} item ${String(i).padStart(6, "0")}`).join("\n");

describe.each([
  ["a bullet list", (_i: number) => "-"],
  ["an ordered list written with one number", (_i: number) => "1."],
])("the first item of %s", (_name, mark) => {
  it.each([
    ["Enter", "at the end of a task", "- [ ] task‸"],
    ["Enter", "in the middle of a task's text", "- [ ] ta‸sk"],
    ["Enter", "at the end of a plain item", "- plain‸"],
    ["Backspace", "inside a task's text", "- [ ] ta‸sk"],
    ["Backspace", "inside a plain item's text", "- pl‸ain"],
  ])("reads as much on %s %s whatever the list's length", (key, _where, first) => {
    const doc = (count: number) => `${first.replace("-", mark(0))}\n${rest(count, mark)}`;
    const small = readsOfKey(doc(500), key);
    const large = readsOfKey(doc(5_000), key);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBe(true);
  });
});

describe.each([
  ["a bullet list", "-"],
  ["an ordered list written with one number", "1."],
  ["a list of tasks", "- [ ]"],
])("the empty first item of %s", (_name, mark) => {
  const under = " ".repeat(mark.startsWith("-") ? 2 : 3);
  it.each([
    ["a letter typed in it", `${mark} ‸`, "a"],
    ["Backspace that takes the marker of the item under it", `${mark} \n${mark} ‸word`, "Backspace"],
    ["Backspace that takes the indent of the line under it", `${mark} \n${under}‸word`, "Backspace"],
    ["Backspace that joins the line under it", `${mark} \n${under}a\n‸word`, "Backspace"],
    ["Enter in the line under it", `${mark} \n${under}wo‸rd`, "Enter"],
    ["a letter typed in the line under it", `${mark} \n${under}wo‸rd`, "a"],
  ])("reads as much for %s whatever the list's length", (_what, head, key) => {
    const doc = (count: number) => `${head}\n${rest(count, () => mark)}`;
    const small = readsOfKey(doc(500), key);
    const large = readsOfKey(doc(5_000), key);
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBe(true);
  });
});

describe("Backspace on the empty marker of a list's first item", () => {
  const bullets = (count: number) => `- ‸\n${rest(count, () => "-")}`;
  const counting = (count: number) => `2. ‸\n${rest(count, (i) => `${i + 3}.`)}`;

  it("reads as much in a bullet list whatever the list's length", () => {
    const small = readsOfKey(bullets(500), "Backspace");
    const large = readsOfKey(bullets(5_000), "Backspace");
    expect(readsAsMuch(large, small), `${JSON.stringify(large)} vs ${JSON.stringify(small)}`).toBe(true);
  });

  // Every number after the first item moves down by one, so the reads grow
  // with the list, by a fixed number of lines and tree steps for each item: the lines read
  // and written again, and the tree walked, a few times over.
  it("reads a fixed number of lines and tree steps for each item whose number it moves", () => {
    const items = 5_000;
    const reads = readsOfKey(counting(items), "Backspace");
    expect(reads.linesRead, JSON.stringify(reads)).toBeLessThanOrEqual(13.1 * items);
    expect(reads.treeSteps, JSON.stringify(reads)).toBeLessThanOrEqual(118 * items);
  });
});
