// @vitest-environment jsdom
/** The empty line between the first line of an item and what is under it goes
 *  with the last letter there, and comes back with the next one. */
import { history, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it, vi } from "vitest";

import { compose, cut, press } from "../actions/perform";
import { marked, mount, paste, type, unmount } from "../lineKeys/drive";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

const open = (note: string): EditorView => (view = mount(note, [{ name: "undo", version: "1.0.0", extensions: [history()] }]));

/** An input method that starts, and ends with nothing. */
function cancelComposition(own: EditorView): void {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  own.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  own.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
  vi.runAllTimers();
  vi.useRealTimers();
}

const NOTES: [string, string, string][] = [
  ["- a‸\n\n  b", "- ‸\n  b", "- c‸\n\n  b"],
  ["1. a‸\n\n   b\n2. d", "1. ‸\n   b\n2. d", "1. c‸\n\n   b\n2. d"],
  ["> - a‸\n>\n>   b", "> - ‸\n>   b", "> - c‸\n>\n>   b"],
  ["- a‸\n\n\n\n  b", "- ‸\n  b", "- c‸\n\n\n\n  b"],
  ["- a‸\n\n      code", "- ‸\n      code", "- c‸\n\n      code"],
  ["- a‸\n  b", "- ‸\n  b", "- c‸\n  b"],
];

it.each(NOTES)("a letter deleted and one typed: %j", (note, without, after) => {
  const own = open(note);
  press(own, "Backspace");
  expect(marked(own)).toBe(without);
  type(own, "c");
  expect(marked(own)).toBe(after);
  while (undo(own));
  expect(marked(own)).toBe(note);
});

it.each(NOTES)("a letter deleted and one put in by an input method: %j", (note, _without, after) => {
  const own = open(note);
  press(own, "Backspace");
  compose(own, "c");
  expect(marked(own)).toBe(after);
});

it.each(NOTES)("a letter deleted and one pasted: %j", (note, _without, after) => {
  const own = open(note);
  press(own, "Backspace");
  paste(own, { text: "c" });
  expect(marked(own)).toBe(after);
});

it("an edit elsewhere in between", () => {
  const own = open("p\n\n- a‸\n\n  b");
  press(own, "Backspace");
  own.dispatch({ changes: { from: 0, insert: "q" }, userEvent: "input.type" });
  type(own, "c");
  expect(marked(own)).toBe("qp\n\n- c‸\n\n  b");
});

it("the marker taken too", () => {
  const own = open("- a‸\n\n  b");
  press(own, "Backspace");
  press(own, "Enter");
  expect(marked(own)).toBe("‸\n\n  b");
});

it("the text cut and typed again", () => {
  const own = open("- «a»\n\n  b");
  cut(own);
  type(own, "c");
  expect(marked(own)).toBe("- c‸\n\n  b");
});

it.each([
  ["  b\n", "- c‸\n- d"],
  ["  b", "- c‸\n\n- d"],
])("what was under the item deleted too: %j", (gone, after) => {
  const own = open("- a‸\n\n  b\n- d");
  press(own, "Backspace");
  const from = own.state.doc.toString().indexOf(gone);
  own.dispatch({ selection: { anchor: from, head: from + gone.length } });
  press(own, "Backspace");
  own.dispatch({ selection: { anchor: 2 } });
  type(own, "c");
  expect(marked(own)).toBe(after);
});

it.each([
  [" c", "-  c‸\n\n   b"],
  ["**c", "- **c‸\n\n  b"],
  ["-c", "- -c‸\n\n  b"],
])("a sign or a space typed before the letter: %j", (text, after) => {
  const own = open("- a‸\n\n  b");
  press(own, "Backspace");
  type(own, text);
  expect(marked(own)).toBe(after);
});

it.each(["- «a»\n\n  b", "- ‸\n  b", "- ‸\n  - b"])("an input method that puts nothing in leaves the note as it was: %j", (note) => {
  const own = open(note);
  cancelComposition(own);
  expect(marked(own)).toBe(note);
});

it("a dead key taken back after a letter was deleted, and a letter typed", () => {
  const own = open("- a‸\n\n  b");
  press(own, "Backspace");
  cancelComposition(own);
  expect(marked(own)).toBe("- ‸\n  b");
  type(own, "c");
  expect(marked(own)).toBe("- c‸\n\n  b");
});
