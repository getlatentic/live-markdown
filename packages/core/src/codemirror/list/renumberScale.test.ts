// @vitest-environment jsdom
// A key in a long ordered list maps positions through its changes in time
// that grows with the list, not with its square. ChangeDesc.mapPos and
// ChangeDesc.length scan every section of their change set, so the test
// adds up the sections each call scans.
import { syntaxTree } from "@codemirror/language";
import { ChangeDesc, EditorState, Text } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mount, press, unmount } from "../lineKeys/drive";

const ITEMS = 2000;
const list = (mark: (i: number) => string) => Array.from({ length: ITEMS }, (_, i) => `${mark(i)} item ${i}`);

/** Runs `key` on `doc` and returns the lines after it, the state updates
 *  it made, and the sections its position mappings scanned. */
function measured(doc: string, key: Parameters<typeof press>[1]) {
  const view = mount(doc);
  const update = vi.spyOn(EditorState.prototype, "update");
  const mapPos = ChangeDesc.prototype.mapPos;
  const length = Object.getOwnPropertyDescriptor(ChangeDesc.prototype, "length")!.get!;
  const sections = (desc: ChangeDesc) => (desc as unknown as { sections: readonly number[] }).sections.length;
  let scanned = 0;
  vi.spyOn(ChangeDesc.prototype, "mapPos").mockImplementation(function (this: ChangeDesc, ...args) {
    scanned += sections(this);
    return mapPos.apply(this, args);
  });
  vi.spyOn(ChangeDesc.prototype, "length", "get").mockImplementation(function (this: ChangeDesc) {
    scanned += sections(this);
    return length.call(this);
  });
  press(view, key);
  const updates = update.mock.calls.length;
  const lines = view.state.doc.toString().split("\n");
  vi.restoreAllMocks();
  unmount(view);
  return { lines, updates, scanned };
}

describe("numbering a long list after a key", () => {
  afterEach(() => vi.restoreAllMocks());

  it("Backspace numbers the items after against one parse", () => {
    const { lines, updates, scanned } = measured(list((i) => `${i + 1}.`).join("\n").replace("2. item 1", "2. ‸item 1"), "Backspace");
    expect(lines[1]).toBe("   item 1");
    expect(lines[2]).toBe("2. item 2");
    expect(lines[ITEMS - 1]).toBe(`${ITEMS - 1}. item ${ITEMS - 1}`);
    expect(updates).toBeLessThan(20);
    expect(scanned).toBeLessThan(200 * ITEMS);
  });

  it("Tab numbers the items after in time that grows with the list", () => {
    const { lines, scanned } = measured(list((i) => `${i + 1}.`).join("\n").replace("2. item 1", "2. ‸item 1"), "Tab");
    expect(lines[1]).toBe("   1. item 1");
    expect(lines[2]).toBe("2. item 2");
    expect(scanned).toBeLessThan(200 * ITEMS);
  });

  it("Shift-Tab numbers the items after in time that grows with the list", () => {
    const items = list((i) => `   ${i + 1}.`);
    const { lines, scanned } = measured(`1. top\n${items.join("\n").replace("   1. item 0", "   1. ‸item 0")}`, { key: "Tab", shift: true });
    expect(lines[1]).toBe("2. item 0");
    expect(lines[2]).toBe("   1. item 1");
    expect(scanned).toBeLessThan(200 * ITEMS);
  });
});

describe("Tab over a long selected list", () => {
  // Whether every item of a list moved is read once per list, not once per item.
  it("steps through each list once", () => {
    const items = list((i) => `${i + 1}.`);
    const doc = `0. top\n«${items.join("\n")}»`;
    const { text, steps } = counted(doc, "Tab");
    expect(text.split("\n")[1]).toBe("   1. item 0");
    expect(steps).toBeLessThan(200 * ITEMS);
  });
});

/** Runs `key` on `doc` and counts the state updates, tree walks, child
 *  lookups by name and steps between siblings it made. A lookup by name
 *  scans every child, so one per line of a long item is a cost in the
 *  square of its length; so is a walk over every block per changed line. */
function counted(doc: string, key: Parameters<typeof press>[1]) {
  const view = mount(doc);
  const tree = syntaxTree(view.state);
  const node = Object.getPrototypeOf(tree.topNode) as { getChild: (...args: unknown[]) => unknown };
  const update = vi.spyOn(EditorState.prototype, "update");
  const iterate = vi.spyOn(Object.getPrototypeOf(tree) as { iterate: (...args: unknown[]) => unknown }, "iterate");
  const getChild = vi.spyOn(node, "getChild");
  const next = vi.spyOn(node as unknown as { nextSibling: unknown }, "nextSibling", "get");
  const prev = vi.spyOn(node as unknown as { prevSibling: unknown }, "prevSibling", "get");
  press(view, key);
  const steps = next.mock.calls.length + prev.mock.calls.length;
  const counts = { updates: update.mock.calls.length, iterates: iterate.mock.calls.length, lookups: getChild.mock.calls.length, steps };
  const text = view.state.doc.toString();
  vi.restoreAllMocks();
  unmount(view);
  return { text, ...counts };
}

describe("numbering after a key in a long item", () => {
  const body = (part: string) => Array.from({ length: ITEMS }, () => part).join("");

  it("restores many sub-lists against a bounded number of parses", () => {
    const { text, updates, iterates, lookups, steps } = counted(`1. ‸a\n${body("\n   p\n   5. x")}`, "Backspace");
    expect(text.startsWith("a\n\n   p\n   1. x\n   p\n   1. x\n")).toBe(true);
    expect(updates).toBeLessThan(20);
    expect(iterates).toBeLessThan(20);
    expect(lookups).toBeLessThan(ITEMS);
    expect(steps).toBeLessThan(50 * ITEMS);
  });

  it("restores sub-lists that the edit leaves as blocks of their own", () => {
    // With an empty line between them, each sub-list becomes a block of the
    // note once the marker goes: every changed line sits among thousands of
    // blocks the trees before and after do not share.
    const { text, steps } = counted(`1. ‸a\n${body("\n\n   p\n   5. x")}`, "Backspace");
    expect(text.startsWith("a\n\n\n   p\n   1. x\n\n   p\n   1. x\n")).toBe(true);
    expect(steps).toBeLessThan(50 * ITEMS);
  });

  it("walks a long item's sub-lists without a lookup per line", () => {
    const tab = counted(`1. x\n2. ‸a\n${body("\n   p\n   5. x")}`, "Tab");
    expect(tab.text.startsWith("1. x\n   1. a\n\n      p\n      5. x\n      p\n")).toBe(true);
    const shiftTab = counted(`1. x\n   1. a\n   2. ‸\n${body("\n      p\n      5. x")}`, { key: "Tab", shift: true });
    for (const { iterates, lookups } of [tab, shiftTab]) {
      expect(iterates).toBeLessThan(20);
      expect(lookups).toBeLessThan(ITEMS);
    }
  });
});

describe("Shift-Tab over a long selected list at the margin", () => {
  // The lines past the selection are read once, not once per item.
  it("reads the list's lines in time that grows with the list", () => {
    const doc = `«${list(() => " -").join("\n")}»`;
    const view = mount(doc);
    const line = vi.spyOn(Text.prototype, "line");
    press(view, { key: "Tab", shift: true });
    const reads = line.mock.calls.length;
    const lines = view.state.doc.toString().split("\n");
    vi.restoreAllMocks();
    unmount(view);
    expect(lines[0]).toBe("- item 0");
    expect(lines[ITEMS - 1]).toBe(`- item ${ITEMS - 1}`);
    expect(reads).toBeLessThan(100 * ITEMS);
  });
});

describe("Shift-Tab over a long selected list before many empty lines", () => {
  // The empty lines after the list are read once, not once per item.
  it("reads the lines after the list in time that grows with the list", () => {
    const doc = `«- top\n${list(() => "  -").join("\n")}\n${"\n".repeat(ITEMS)}para»`;
    const view = mount(doc);
    const line = vi.spyOn(Text.prototype, "line");
    press(view, { key: "Tab", shift: true });
    const reads = line.mock.calls.length;
    const lines = view.state.doc.toString().split("\n");
    vi.restoreAllMocks();
    unmount(view);
    expect(lines[1]).toBe("- item 0");
    expect(reads).toBeLessThan(100 * ITEMS);
  });
});

