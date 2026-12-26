/**
 * @browser: where the line-start rule gives way, in the whole component with
 * real keys and clicks: source mode shows its markers, a clicked list number
 * is open for typing, and whole lines pasted at a line's text go above it.
 */

import type { EditorView } from "@codemirror/view";
import { userEvent } from "@vitest/browser/context";
import { afterEach, describe, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditorMode } from "../../createMarkdownEditor";
import { CARET, marked } from "../lineKeys/drive";

let close: (() => void) | null = null;

afterEach(() => {
  close?.();
  close = null;
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

async function open(before: string, mode: MarkdownEditorMode): Promise<EditorView> {
  close?.();
  const parent = document.body.appendChild(document.createElement("div"));
  const editor = createMarkdownEditor(parent, { value: before.replace(CARET, ""), mode, onChange: () => {} });
  close = () => {
    editor.destroy();
    parent.remove();
  };
  const { view } = editor;
  view.dispatch({ selection: { anchor: before.indexOf(CARET) } });
  view.focus();
  await settled();
  return view;
}

async function press(...keys: string[]): Promise<void> {
  for (const key of keys) {
    await userEvent.keyboard(key);
    await settled();
  }
}

function paste(view: EditorView, text: string): void {
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", text);
  view.contentDOM.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
}

const mac = /Mac/.test(navigator.platform);
const LINE_START = mac ? "{Meta>}{ArrowLeft}{/Meta}" : "{Home}";

describe("source mode, where the markers show", () => {
  it.each([
    ["p\n\n# He‸ad", ["{Home}", "Z"], "p\n\nZ‸# Head"],
    ["# He‸ad", [LINE_START, "{Delete}"], "‸ Head"],
    ["> a‸b", [LINE_START, ">"], ">‸> ab"],
    ["p\n- a‸b", ["{Home}", "#"], "p\n#‸- ab"],
    ["‸# Head", ["Z"], "Z‸# Head"],
    ["$$\na\n+ b‸\n$$", ["{Home}", "Z"], "$$\na\nZ‸+ b\n$$"],
    ["ab\n- ‸item", ["{ArrowLeft}", "Z"], "ab\n-Z‸ item"],
    ["# Head‸", ["{Shift>}{Home}{/Shift}", "Z"], "Z‸"],
    ["# Head‸", ["{Shift>}{Home}{/Shift}", "{Backspace}"], "‸"],
    ["ab\n# ‸Head", ["{Backspace}"], "ab\n#‸Head"],
    ["ab\n- ‸item", ["{Backspace}"], "ab\n-‸item"],
    ["ab‸\n# Head", ["{Delete}"], "ab‸# Head"],
    ["a **b‸** c", ["{Backspace}"], "a **‸** c"],
    ...(mac ? [["p\n# He‸ad", ["{Meta>}{Backspace}{/Meta}"], "p\n‸ad"] as [string, string[], string]] : []),
  ])("%j, %j", async (before, keys, after) => {
    const view = await open(before, "source");
    await press(...keys);
    expect(marked(view)).toBe(after);
  });
});

describe("an ordered item's number, opened by a click", () => {
  async function clickNumber(view: EditorView): Promise<void> {
    const number = view.contentDOM.querySelector(".cm-ordered-marker")!;
    const box = number.getBoundingClientRect();
    await userEvent.click(number, { position: { x: box.width * 0.95, y: box.height / 2 } });
    await settled();
  }

  it.each([
    ["11. we discuss‸", ["{Backspace}", "5"], "15‸. we discuss"],
    ["p\n\n1. first‸", ["{Backspace}", "5"], "p\n\n5‸. first"],
    ["> 3. quoted‸", ["{Backspace}", "5"], "> 5‸. quoted"],
    ["11. item‸", ["{ArrowLeft}", "5"], "15‸1. item"],
    ["- a\n  1. item‸", ["{Home}", "5"], "- a\n  5‸1. item"],
    ["11. item‸", ["{Enter}", "5"], "11. 5‸item"],
  ])("%j, %j", async (before, keys, after) => {
    const view = await open(before, "wysiwyg");
    await clickNumber(view);
    await press(...keys);
    expect(marked(view)).toBe(after);
  });
});

describe("whole lines pasted at a line's text", () => {
  it.each([
    ["p\n\n# He‸ad", "## New\n", "p\n\n## New\n# ‸Head"],
    ["p\n\n- he‸ad", "x\ny\n", "p\n\nx\ny\n- ‸head"],
    ["p\n\n12. he‸ad", "x\n", "p\n\nx\n\n12. ‸head"],
    ["p\n\n- [ ] he‸ad", "x\n", "p\n\nx\n- [ ] ‸head"],
    ["> he‸ad", "x\n", "> x\n> ‸head"],
    ["plain te‸xt", "x\n", "x\n‸plain text"],
    ["# He‸ad", "new", "# new‸Head"],
    ["- he‸ad", "x\ny", "- x\n  y‸head"],
    ["p\n\n# ‸", "Title\n", "p\n\n# Title\n‸"],
    ["p\n\n- ‸", "x\n", "p\n\n- x\n‸"],
    ["p\n\n- [ ] ‸", "x\n", "p\n\n- [ ] x\n‸"],
    ["p\n\n1. ‸", "x\n", "p\n\n1. x\n‸"],
    ["p\n\n> ‸", "a\nb\n", "p\n\n> a\n> b\n> ‸"],
  ])("Home in %j, then a paste of %j", async (before, text, after) => {
    const view = await open(before, "wysiwyg");
    await press("{Home}");
    paste(view, text);
    expect(marked(view)).toBe(after);
  });

  it("stay where the caret is inside the text", async () => {
    const view = await open("- he‸ad", "wysiwyg");
    paste(view, "x\n");
    expect(marked(view)).toBe("- hex\n  ‸ad");
  });

  it("stay above the heading a note opens with", async () => {
    const view = await open("‸# Head", "wysiwyg");
    paste(view, "x\n");
    expect(marked(view)).toBe("x\n# ‸Head");
  });
});

describe("the caret leaving a table downwards rests at the next line's text", () => {
  const TABLE = "| a |\n| - |\n| b |\n";

  it.each([
    ["# He‸ad", "{ArrowDown}", "# Z‸Head"],
    ["# ‸Head", "{ArrowDown}", "# Z‸Head"],
    ["- ‸item", "{ArrowDown}", "- Z‸item"],
    ["# ‸Head", "{Tab}", "# Z‸Head"],
    ["# ‸Head", "{Enter}", "# Z‸Head"],
    ["pla‸in", "{ArrowDown}", "Z‸plain"],
  ])("into it from %j, out by %s", async (below, key, after) => {
    const view = await open(TABLE + below, "wysiwyg");
    await press("{ArrowUp}");
    expect(view.contentDOM.querySelector(".cm-tablev2-wrap")!.contains(document.activeElement)).toBe(true);
    await press(key, "Z");
    expect(marked(view)).toBe(TABLE + after);
  });
});
