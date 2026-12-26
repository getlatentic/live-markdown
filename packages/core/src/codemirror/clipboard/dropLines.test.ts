// @vitest-environment jsdom
/** A drop reads as the cut and the paste it stands for. */
import { history, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { CARET, marked, mount, unmount } from "../lineKeys/drive";

/** The selection of `before` dragged to the caret in it, as CodeMirror does it. */
function dragged(before: string, how: "move" | "copy" = "move"): string {
  const at = before.replace(/[«»]/g, "").indexOf(CARET);
  const view = mount(before.replace(CARET, ""));
  drop(view, at, view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to), how === "move");
  const after = marked(view);
  unmount(view);
  return after;
}

function drop(view: EditorView, at: number, text: string, moves: boolean): void {
  const { from, to } = view.state.selection.main;
  const insert = { from: at, insert: text };
  const changes = view.state.changes(moves ? [{ from, to }, insert] : insert);
  view.dispatch({ changes, selection: { anchor: changes.mapPos(at, -1), head: changes.mapPos(at, 1) }, userEvent: moves ? "move.drop" : "input.drop" });
}

describe("a line dropped in a sentence gives it its words", () => {
  it.each([
    ["Hel‸lo\n\n«- one\n»- two", "Hel«one»lo\n\n- two"],
    ["Hel‸lo\n\n«# Head\n»\nx", "Hel«Head»lo\n\n\nx"],
    ["Hel‸lo\n\n«# Head»\n\nx", "Hel«Head»lo\n\n# \n\nx"],
    ["- it‸em\n- b\n«- [x] c\n»- d", "- it«c»em\n- b\n- d"],
  ])("%s", (before, after) => {
    expect(dragged(before)).toBe(after);
  });
});

describe("whole lines dropped at the end of a line go under it", () => {
  it.each([
    ["«1. a\n»2. b\n3. c‸", "1. b\n2. c\n«3. a»"],
    ["«1. a\n»2. b‸\n3. c", "1. b\n«2. a\n»3. c"],
    ["«- a\n- b\n»- c\n- d‸", "- c\n- d\n«- a\n- b»"],
    ["«# H\n»text‸\n\nmore", "text\n«# H\n»\nmore"],
  ])("%s", (before, after) => {
    expect(dragged(before)).toBe(after);
  });
});

it.each([
  ["a list's item to its start", "‸1. a\n2. b\n«3. c\n»", "«1. c\n»2. a\n3. b\n"],
  ["a line under a table", "«one\n»two\n\n| a |\n| - |\n| b |‸", "two\n\n| a |\n| - |\n| b |\n\n«one»"],
  ["a line into code", "«# x\n»\n```\nco‸de\n```", "\n```\nco«# x\n»de\n```"],
  ["a selection on itself", "a «b‸c» d", "a «bc» d"],
])("takes %s", (_name, before, after) => {
  expect(dragged(before)).toBe(after);
});

it("copies with the Option key, and leaves the line", () => {
  expect(dragged("Hel‸lo\n\n«- one\n»- two", "copy")).toBe("Hel«one»lo\n\n- one\n- two");
});

it("lands text from another app as a paste does", () => {
  const view = mount("- a‸\n- b");
  drop(view, 3, "- x\n- y", false);
  expect(marked(view)).toBe("- a«x\n- y»\n- b");
  unmount(view);
});

it("comes back whole with one undo", () => {
  const view = mount("«1. a\n»2. b\n3. c", [{ name: "history", version: "1.0.0", extensions: [history()] }]);
  const before = view.state.doc.toString();
  drop(view, before.length, "1. a\n", true);
  expect(view.state.doc.toString()).not.toBe(before);
  undo(view);
  expect(view.state.doc.toString()).toBe(before);
  unmount(view);
});
