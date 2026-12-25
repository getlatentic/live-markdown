// @vitest-environment jsdom
// A drawn block (a formula, a diagram) covers its `$$` or fence lines. The
// caret rests at its edges: arrived at by an arrow, or parked there by a
// Backspace or Delete that would have joined a line onto it. Text typed there
// goes on a line of its own, since on the `$$` or fence line it would stop the
// block opening or closing.
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { mathExtension, mermaidExtension } from "../extensions";
import { marked, mount, paste, press, type, unmount } from "../lineKeys/drive";

const views: EditorView[] = [];
afterEach(() => {
  for (const view of views.splice(0)) unmount(view);
});

function typedAfter(before: string, key: string): string {
  const view = mount(before, [mathExtension, mermaidExtension]);
  views.push(view);
  press(view, key);
  type(view, "Z");
  return marked(view);
}

describe("typing at the edge of a block of math", () => {
  it.each([
    ["Backspace below it", "Backspace", "a\n$$\nx\n$$\n‸b\n\n$$\ny\n$$", "a\n$$\nx\n$$\nZ‸\nb\n\n$$\ny\n$$"],
    ["Delete above it", "Delete", "a‸\n$$\nx\n$$\nb\n\n$$\ny\n$$", "a\nZ‸\n$$\nx\n$$\nb\n\n$$\ny\n$$"],
    ["Right onto it", "ArrowRight", "a‸\n$$\nx\n$$\nb", "a\nZ‸\n$$\nx\n$$\nb"],
    ["Left onto it", "ArrowLeft", "a\n$$\nx\n$$\n‸b", "a\n$$\nx\n$$\nZ‸\nb"],
    ["Left onto it in a list item", "ArrowLeft", "- a\n\n  $$\n  x\n  $$\n  ‸b", "- a\n\n  $$\n  x\n  $$\n  Z‸\n  b"],
    ["Right onto it in a list item", "ArrowRight", "- a‸\n  $$\n  x\n  $$\n  b", "- a\n  Z‸\n  $$\n  x\n  $$\n  b"],
    ["Left onto one that starts the note", "ArrowLeft", "$$\nx\n$$\n‸b", "$$\nx\n$$\nZ‸\nb"],
  ])("after %s puts the text on its own line", (_name, key, before, after) => {
    expect(typedAfter(before, key)).toBe(after);
  });
});

describe("typing at the edge of a diagram", () => {
  it.each([
    ["Right onto it", "ArrowRight", "x‸\n```mermaid\ngraph\n```\ny", "x\nZ‸\n```mermaid\ngraph\n```\ny"],
    ["Left onto it", "ArrowLeft", "x\n```mermaid\ngraph\n```\n‸y", "x\n```mermaid\ngraph\n```\nZ‸\ny"],
  ])("after %s puts the text on its own line", (_name, key, before, after) => {
    expect(typedAfter(before, key)).toBe(after);
  });
});

describe("text put at the edge of a table", () => {
  const TABLE = "| a | b |\n| - | - |\n| c | d |";

  it.each([
    ["one line below it", `${TABLE}‸\n\npara`, "Z", `${TABLE}\n\nZ‸\n\npara`],
    ["two lines below it", `${TABLE}‸`, "Z\nY", `${TABLE}\n\nZ\nY‸`],
    ["whole lines above it", `x\n\n‸${TABLE}`, "Z\nY\n", `x\n\nZ\nY‸\n${TABLE}`],
    ["two lines above one in a quote", "> x\n>\n> ‸| a | b |\n> | - | - |", "Z\nY", "> x\n>\n> Z\n> Y‸\n> | a | b |\n> | - | - |"],
    ["one line above one that starts an item", "- ‸| a | b |\n  | - | - |", "Z", "- Z‸\n  | a | b |\n  | - | - |"],
    ["a row below it", `${TABLE}‸`, "| e | f |", `${TABLE}\n| e | f |‸`],
    ["two lines below one in a quote", "> | a | b |\n> | - | - |‸", "Z\nY", "> | a | b |\n> | - | - |\n>\n> Z\n> Y‸"],
  ])("pastes %s", (_name, before, text, after) => {
    const view = mount(before);
    views.push(view);
    paste(view, { text });
    expect(marked(view)).toBe(after);
  });

  it("types below it", () => {
    const view = mount(`${TABLE}‸`);
    views.push(view);
    type(view, "Zw");
    expect(marked(view)).toBe(`${TABLE}\n\nZw‸`);
  });
});

describe("a paste at the edge of a block of math", () => {
  it("goes on lines of its own", () => {
    const view = mount("a\n$$\nx\n$$‸\nb", [mathExtension]);
    views.push(view);
    paste(view, { text: "Z\nY" });
    expect(marked(view)).toBe("a\n$$\nx\n$$\nZ\nY‸\nb");
  });
});

describe("typing elsewhere is plain typing", () => {
  it.each([
    ["beside an inline formula", "a $x$‸ b", "a $x$Z‸ b"],
    ["at the start of a line below a block", "$$\nx\n$$\n\n‸b", "$$\nx\n$$\n\nZ‸b"],
  ])("%s", (_name, before, after) => {
    const view = mount(before, [mathExtension, mermaidExtension]);
    views.push(view);
    type(view, "Z");
    expect(marked(view)).toBe(after);
  });
});
