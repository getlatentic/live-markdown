// @vitest-environment jsdom
/** Bold, italic and code turned on with nothing selected: the note changes
 *  when the first letter is typed, and the format stays on until it is turned
 *  off or the caret moves. */

import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import { caretContext } from "../caretContext";
import { marked, mount, press, type, unmount } from "../lineKeys/drive";
import { seen } from "../seen/seen";
import { formatCommands } from "./formatCommands";

const B = (view: EditorView) => void formatCommands.toggleBold(view);
const I = (view: EditorView) => void formatCommands.toggleItalic(view);
const C = (view: EditorView) => void formatCommands.toggleInlineCode(view);
const key = (name: string) => (view: EditorView) => void press(view, name);

type Step = string | ((view: EditorView) => void);

function after(before: string, ...steps: Step[]): { doc: string; seen: string } {
  const view = mount(before);
  try {
    for (const step of steps) typeof step === "string" ? type(view, step) : step(view);
    return { doc: marked(view), seen: seen(view) };
  } finally {
    unmount(view);
  }
}

describe("a format turned on", () => {
  it.each(["‸", "- ‸", "a ‸ b", "**bo‸ld**", "a *i‸t*", "# ‸", "- [ ] ‸"])("leaves the note as it is until something is typed: %s", (doc) => {
    expect(after(doc, C).doc).toBe(doc);
  });

  it.each<[string, Step[], string]>([
    ["‸", [B, "hello big world"], "**hello big world‸**"],
    ["‸", [B, "a, b. c!"], "**a, b. c!‸**"],
    ["‸", [B, "hello ", B, "x"], "**hello** x‸"],
    ["‸", [B, "hello", B, " x"], "**hello** x‸"],
    ["‸", [B, "ab", B, "c"], "**ab**c‸"],
    ["‸", [B, "ab", B, B, "c"], "**abc‸**"],
    ["‸", [B, " a"], " **a‸**"],
    ["‸", [B, I, "a b"], "***a b‸***"],
    ["‸", [B, "a ", I, "b"], "**a *b‸***"],
    ["‸", [B, "a ", I, "b", I, "c"], "**a *b*c‸**"],
    ["‸", [B, I, "a ", I, "b"], "***a* b‸**"],
    ["‸", [C, "a b"], "`a b‸`"],
    ["**bo‸ld**", [I, "x y"], "**bo*x y‸*ld**"],
    ["**bold‸**", [I, "x"], "**bold*x‸***"],
    ["*i‸t*", [B, "x"], "*i**x‸**t*"],
    ["a **b‸** c", [C, "x"], "a **b`x‸`** c"],
    ["‸- item", [B, "x"], "- **x‸**item"],
    ["ab‸cd", [B, "x.y"], "ab**x.y‸**cd"],
  ])("%s %#", (before, steps, expected) => {
    expect(after(before, ...steps).doc).toBe(expected);
  });

  it.each<[string, Step[], string]>([
    ["ab‸cd", [B, "."], "ab.cd"],
    ["ab‸cd", [B, "x."], "abx.cd"],
    ["ab‸cd", [B, ".x"], "ab.xcd"],
    ["**bo‸ld**", [I, "."], "bo.ld"],
    ["**bo‸ld**", [I, "x."], "box.ld"],
  ])("shows no marker beside punctuation in a word: %s %#", (before, steps, expected) => {
    expect(after(before, ...steps).seen).toBe(expected);
  });

  it.each<[string, Step[], string]>([
    ["a ‸b", [B, key("ArrowLeft"), "x"], "ax‸ b"],
    ["- a‸", [B, key("Enter"), "x"], "- a\n- x‸"],
    ["a‸", [B, key("Backspace"), "x"], "ax‸"],
    ["‸", [B, "a", key("Backspace"), "b"], "**b‸**"],
    ["‸", [B, "ab c", key("Backspace"), key("Backspace"), "x"], "**abx‸**"],
    ["a‸", ["b", B, key("Backspace"), key("Backspace")], "a‸"],
  ])("ends with the caret's move, not with a letter taken back: %s %#", (before, steps, expected) => {
    expect(after(before, ...steps).doc).toBe(expected);
  });

  it("is what the toolbar shows", () => {
    const view = mount("a ‸");
    const { bold: before } = caretContext(view.state);
    B(view);
    const { bold: on } = caretContext(view.state);
    type(view, "b ");
    const { bold: typed } = caretContext(view.state);
    B(view);
    const { bold: off } = caretContext(view.state);
    unmount(view);
    expect([before, on, typed, off]).toEqual([false, true, true, false]);
  });

  it("stays on when the caret is put where it is", () => {
    const view = mount("a ‸");
    B(view);
    view.dispatch({ selection: view.state.selection });
    type(view, "b");
    expect(marked(view)).toBe("a **b‸**");
    unmount(view);
  });

  it("formats what an input method composed, once it is done", async () => {
    // The wait lets the editor measure its text, and jsdom has no layout.
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect ??= () => new DOMRect();
    const view = mount("a ‸");
    B(view);
    view.dispatch({ changes: { from: 2, insert: "n" }, selection: { anchor: 3 }, userEvent: "input.type.compose.start" });
    view.dispatch({ changes: { from: 2, to: 3, insert: "に" }, selection: { anchor: 3 }, userEvent: "input.type.compose" });
    expect(view.state.doc.toString()).toBe("a に");
    view.contentDOM.dispatchEvent(new CompositionEvent("compositionend"));
    await vi.waitFor(() => expect(marked(view)).toBe("a **に‸**"), 5000);
    unmount(view);
  });

  it.each([
    ["a space", (view: EditorView) => type(view, " "), "a **한** ‸"],
    ["a letter", (view: EditorView) => type(view, "b"), "a **한b‸**"],
    ["Enter", key("Enter"), "a **한**\n‸"],
  ])("formats it when %s ends the composition", (_name, act, expected) => {
    const view = mount("a ‸");
    B(view);
    view.dispatch({ changes: { from: 2, insert: "한" }, selection: { anchor: 3 }, userEvent: "input.type.compose.start" });
    view.contentDOM.dispatchEvent(new CompositionEvent("compositionend"));
    act(view);
    expect(marked(view)).toBe(expected);
    unmount(view);
  });
});
