// @vitest-environment jsdom
// A key in a long ordered list maps positions through its changes in time
// that grows with the list, not with its square. ChangeDesc.mapPos and
// ChangeDesc.length scan every section of their change set, so the test
// adds up the sections each call scans.
import { ChangeDesc, EditorState } from "@codemirror/state";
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
