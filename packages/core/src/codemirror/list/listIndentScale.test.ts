// @vitest-environment jsdom
// Shift-Tab over a long selection looks at each line a bounded number of
// times, not once for every selected line below it.
import { EditorSelection } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";

const lookups = vi.hoisted(() => ({ count: 0, parses: 0 }));
vi.mock("../core/treeAt", async (load) => {
  const real = await load<typeof import("../core/treeAt")>();
  return {
    ...real,
    treeAt: (...args: Parameters<typeof real.treeAt>) => (lookups.count++, real.treeAt(...args)),
    treeUntil: (...args: Parameters<typeof real.treeUntil>) => (lookups.parses++, real.treeUntil(...args)),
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

  it("parses no further to number when no ordered item moves", () => {
    const view = makeEditor("- a\n  - b", "- a\n  - b".length);
    lookups.parses = 0;
    expect(outdentListItem(view)).toBe(true);
    expect(text(view)).toBe("- a\n- b");
    expect(lookups.parses).toBe(0);
  });
});
