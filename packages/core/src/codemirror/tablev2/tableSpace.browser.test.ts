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

  it("still opens a cell clicked in the grid", async () => {
    const { view, wrap } = open(`top\n\n${TABLE}\n\nend`);
    await userEvent.click(wrap.querySelector("td")!);
    expect(view.state.selection.main.head).toBe(0);
    expect(wrap.querySelector("td")!.getAttribute("contenteditable")).not.toBeNull();
  });
});
