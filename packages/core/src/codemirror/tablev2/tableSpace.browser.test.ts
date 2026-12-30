/**
 * @browser tier: the space a drawn table keeps above and below its grid. It
 * is the same on both sides, holds the "+" that adds a column, and a click in
 * it puts the caret on the line beside the table.
 */

import type { EditorView } from "@codemirror/view";
import { userEvent } from "@vitest/browser/context";
import { afterEach, describe, expect, it } from "vitest";

import { editorBaseTheme } from "../core/editorTheme";
import { mount, unmount } from "../lineKeys/drive";
import { SELECTED_CLASS } from "./tableV2Selection";

const TABLE = "| a | b |\n| - | - |\n| c | d |";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

function open(doc: string) {
  view = mount(`‸${doc}`, [{ name: "theme", version: "0", extensions: [editorBaseTheme] }]);
  const wrap = view.dom.querySelector<HTMLElement>(".cm-table-wrap")!;
  const [outer, grid] = [wrap, wrap.querySelector("table")!].map((el) => el.getBoundingClientRect());
  return { view, wrap, above: grid.top - outer.top, below: outer.bottom - grid.bottom, height: outer.height };
}

async function clickIn(wrap: HTMLElement, y: number): Promise<void> {
  await userEvent.click(wrap, { position: { x: 120, y } });
}

function dragOver(from: Element, to: Element): void {
  for (const [type, cell] of [["mousedown", from], ["mousemove", to], ["mouseup", to]] as const) {
    const { left, top } = cell.getBoundingClientRect();
    cell.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: left + 5, clientY: top + 5 }));
  }
}

describe("the space around a table", () => {
  it("is the same above and below, with room for the button that adds a column", () => {
    const { above, below } = open(`top\n\n${TABLE}\n\nend`);
    expect(above).toBeCloseTo(below, 0);
    expect(above).toBeGreaterThanOrEqual(20);
  });

  it("puts the caret on the line above, clicked above the table", async () => {
    const doc = `end\n\nabove\n\n${TABLE}\n\nend`;
    const { view, wrap, above } = open(doc);
    await clickIn(wrap, above / 2);
    expect(view.state.selection.main.head).toBe(doc.indexOf("| a") - 1);
    expect(view.hasFocus).toBe(true);
  });

  it("puts the caret at the text of the line below, clicked below the table", async () => {
    const doc = `top\n\n${TABLE}\n# After`;
    const { view, wrap, height, below } = open(doc);
    await clickIn(wrap, height - below / 2);
    expect(view.state.selection.main.head).toBe(doc.indexOf("After"));
  });

  it("takes the keys from selected cells when it is clicked", async () => {
    const doc = `top\n\n${TABLE}\n\nend`;
    const { view, wrap, height, below } = open(doc);
    dragOver(wrap.querySelector("th")!, wrap.querySelectorAll("td")[1]);
    expect(wrap.querySelectorAll(`.${SELECTED_CLASS}`)).toHaveLength(4);
    await clickIn(wrap, height - below / 2);
    expect(view.dom.querySelectorAll(`.${SELECTED_CLASS}`)).toHaveLength(0);
    await userEvent.keyboard("x");
    expect(view.state.doc.toString()).toBe(`top\n\n${TABLE}\n\nx\nend`);
  });

  it("lets text be typed on either side of a note that is only a table", async () => {
    const after = open(TABLE);
    await clickIn(after.wrap, after.height - after.below / 2);
    await userEvent.keyboard("x");
    expect(after.view.state.doc.toString()).toBe(`${TABLE}\n\nx`);
    unmount(after.view);

    const before = open(TABLE);
    await clickIn(before.wrap, before.above / 2);
    await userEvent.keyboard("x");
    expect(before.view.state.doc.toString()).toBe(`x\n${TABLE}`);
  });

  it("still opens a cell clicked in the grid", async () => {
    const { view, wrap } = open(`top\n\n${TABLE}\n\nend`);
    await userEvent.click(wrap.querySelector("td")!);
    expect(view.state.selection.main.head).toBe(0);
    expect(wrap.querySelector("td")!.getAttribute("contenteditable")).not.toBeNull();
  });
});

describe("the look of a table", () => {
  it("lines up the smaller text of the header with its column", () => {
    const { wrap } = open(`top\n\n${TABLE}\n\nend`);
    const [head, cell] = ["th", "td"].map((tag) => getComputedStyle(wrap.querySelector(tag)!));
    expect(parseFloat(head.fontSize)).toBeLessThan(parseFloat(cell.fontSize));
    expect(head.paddingInlineStart).toBe(cell.paddingInlineStart);
  });

  it("tints a selected header as it tints a cell", () => {
    const { wrap } = open(`top\n\n${TABLE}\n\nend`);
    dragOver(wrap.querySelector("th")!, wrap.querySelectorAll("td")[1]);
    const [head, cell] = ["th", "td"].map((tag) => getComputedStyle(wrap.querySelector(tag)!).backgroundColor);
    expect(head).toBe(cell);
    expect(cell).not.toBe("rgba(0, 0, 0, 0)");
  });
});
