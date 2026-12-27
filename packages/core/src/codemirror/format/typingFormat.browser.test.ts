/**
 * @browser: bold, italic and code pressed with nothing selected, in the whole
 * component with real keys: the note stays as it is until something is typed,
 * what is typed has the format, and no marker shows.
 */

import type { EditorView } from "@codemirror/view";
import { userEvent } from "@vitest/browser/context";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMarkdownEditor, type MarkdownEditorMode } from "../../createMarkdownEditor";
import { CARET, marked } from "../lineKeys/drive";

let close: (() => void) | null = null;

afterEach(() => {
  close?.();
  close = null;
  vi.restoreAllMocks();
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

async function pressing(before: string, keys: string[], mode: MarkdownEditorMode = "wysiwyg"): Promise<EditorView> {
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
  for (const key of keys) {
    await userEvent.keyboard(key);
    await settled();
  }
  return view;
}

const mod = /Mac/.test(navigator.platform) ? "Meta" : "Control";
const BOLD = `{${mod}>}b{/${mod}}`;
const ITALIC = `{${mod}>}i{/${mod}}`;
const CODE = `{${mod}>}e{/${mod}}`;
const UNDO = `{${mod}>}z{/${mod}}`;

const LINES = ["- a\n- ‸", "1. ‸", "- [ ] ‸", "# ‸", "> ‸", "‸", "ab ‸ cd", "a\n\n‸"];

describe.each([["bold", BOLD, "**"], ["italic", ITALIC, "*"], ["code", CODE, "`"]])("%s", (_name, key, marker) => {
  it.each(LINES)("in %j shows no marker, and formats what is typed", async (before) => {
    const view = await pressing(before, [key]);
    expect(marked(view)).toBe(before);
    expect(view.contentDOM.textContent).not.toContain(marker);
    expect(view.contentDOM.querySelector("hr")).toBeNull();
    expect(view.coordsAtPos(view.state.selection.main.head)).not.toBeNull();
    await userEvent.keyboard("x");
    await settled();
    expect(marked(view)).toBe(before.replace(CARET, `${marker}x${CARET}${marker}`));
    expect(view.contentDOM.textContent).not.toContain(marker);
  });

  it("pressed twice leaves the line as it was", async () => {
    expect(marked(await pressing("- a\n- ‸", [key, key]))).toBe("- a\n- ‸");
  });
});

it.each([
  ["- a\n- ‸", [BOLD, "{Backspace}"], "- a\n- ‸"],
  ["- a\n- ‸", [BOLD, "{ArrowUp}"], "- ‸a\n- "],
  ["ab ‸ cd", [BOLD, "{ArrowLeft}"], "ab‸  cd"],
  ["ab ‸ cd", [BOLD, "{ArrowRight}"], "ab  ‸cd"],
  ["ab ‸ cd", [BOLD, "{End}"], "ab  cd‸"],
  ["ab ‸ cd", [BOLD, "{Shift>}{ArrowRight}{/Shift}", "x"], "ab x‸cd"],
  ["- a\n- b‸", [BOLD, "{Enter}"], "- a\n- b\n- ‸"],
  ["- a\n- ‸", [BOLD, "{Tab}"], "- a\n  - ‸"],
  ["ab ‸ cd", [BOLD, "{Delete}"], "ab ‸cd"],
  ["ab ‸ cd", [BOLD, UNDO], "ab ‸ cd"],
  ["ab ‸ cd", ["x", BOLD, "{ArrowLeft}", UNDO], "ab ‸ cd"],
  ["ab ‸ cd", [BOLD, ITALIC, "x"], "ab ***x‸*** cd"],
  ["ab ‸ cd", [BOLD, ITALIC, BOLD, "x"], "ab *x‸* cd"],
  ["ab ‸ cd", [BOLD, ITALIC, ITALIC, "x"], "ab **x‸** cd"],
  ["ab ‸ cd", [BOLD, ITALIC, "{ArrowUp}"], null],
  ["**a** ‸", [BOLD, BOLD], "**a** ‸"],
  ["‸", [BOLD, "hello big world", BOLD, " and on"], "**hello big world** and on‸"],
  ["**bo‸ld**", [ITALIC, "x y"], "**bo*x y‸*ld**"],
  ["‸", [BOLD, "a, b.", UNDO], "‸"],
])("%j, %j", async (before, keys, after) => {
  // An undo stops at a pause of half a second, which a busy machine can make.
  vi.spyOn(Date, "now").mockReturnValue(Date.now());
  const view = await pressing(before, keys as string[]);
  if (after === null) expect(view.state.doc.toString()).toBe((before as string).replace(CARET, ""));
  else expect(marked(view)).toBe(after);
});

it("source mode shows the markers and keeps them", async () => {
  const view = await pressing("ab ‸ cd", [BOLD], "source");
  expect(view.contentDOM.textContent).toContain("****");
  await userEvent.keyboard("{End}");
  expect(view.state.doc.toString()).toBe("ab **** cd");
});
