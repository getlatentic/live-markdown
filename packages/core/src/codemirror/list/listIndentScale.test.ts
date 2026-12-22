// @vitest-environment jsdom
// Shift-Tab over a long selection looks at each line a bounded number of
// times, not once for every selected line below it.
import { forceParsing } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { measureReads } from "../core/workCounters";

const lookups = vi.hoisted(() => ({ count: 0 }));
vi.mock("../core/treeAt", async (load) => {
  const real = await load<typeof import("../core/treeAt")>();
  return {
    ...real,
    treeAt: (...args: Parameters<typeof real.treeAt>) => (lookups.count++, real.treeAt(...args)),
  };
});

const { outdentListItem } = await import("./listIndent");

describe("Shift-Tab over a long selection", () => {
  afterEach(destroyEditors);

  it("looks up the tree a bounded number of times per line", () => {
    const items = Array.from({ length: 1000 }, (_, i) => `   - item ${i}`);
    const doc = `- top\n${items.join("\n")}`;
    const view = makeEditor(doc, "- top\n   ".length);
    view.dispatch({ selection: EditorSelection.range("- top\n".length, doc.length) });
    lookups.count = 0;
    expect(outdentListItem(view)).toBe(true);
    expect(text(view)).toBe(`- top\n${items.map((item) => item.slice(3)).join("\n")}`);
    expect(lookups.count).toBeLessThan(10 * items.length);
  });

  it("looks up the tree a bounded number of times for one caret under its parent", () => {
    const items = Array.from({ length: 1000 }, (_, i) => `- item ${i}`);
    const doc = `${items.join("\n")}\n  - sub`;
    const view = makeEditor(doc, doc.length);
    lookups.count = 0;
    expect(outdentListItem(view)).toBe(true);
    expect(text(view)).toBe(`${items.join("\n")}\n- sub`);
    expect(lookups.count).toBeLessThan(50);
  });

  it("looks up the tree a bounded number of times for a caret on a top-level item", () => {
    const items = Array.from({ length: 1000 }, (_, i) => `- item ${i}`);
    const doc = items.join("\n");
    const view = makeEditor(doc, doc.length);
    lookups.count = 0;
    expect(outdentListItem(view)).toBe(true);
    expect(text(view)).toBe(doc);
    expect(lookups.count).toBeLessThan(50);
  });

  // The list after already counts on from the moved item: nothing in it
  // moves, so the key reads as many lines whatever its length.
  it("reads a bounded number of lines for a list the item comes to follow", () => {
    const linesRead = (length: number) => {
      const items = Array.from({ length }, (_, i) => `${i + 2}. z`);
      const doc = `- x\n  1. y\n${items.join("\n")}`;
      const view = makeEditor(doc, "- x\n  1. ".length);
      forceParsing(view, doc.length, 1e9);
      const reads = measureReads(() => outdentListItem(view));
      expect(text(view)).toBe(`- x\n1. y\n${items.join("\n")}`);
      return reads.linesRead;
    };
    expect(linesRead(5_000)).toBeLessThanOrEqual(linesRead(500));
  });
});
