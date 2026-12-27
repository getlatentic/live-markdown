// @vitest-environment jsdom
/** What the guard keeps of an edit it adds an empty line to. */
import { Annotation, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { marked, mount, paste, unmount } from "../lineKeys/drive";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

it.each([
  ["a\n‸\n- ", "X\n", "a\nX\n‸\n- "],
  ["a\n‸\n- ", "X\n\n", "a\nX\n\n‸\n- "],
  ["> a\n> ‸\n> - ", "X\n\n", "> a\n> X\n>\n> ‸\n> - "],
  ["a\n‸\n| b |\n| - |", "X\nY\n", "a\nX\nY\n‸\n| b |\n| - |"],
])("keeps the line breaks a paste ends in: %j, %j", (before, text, after) => {
  view = mount(before);
  paste(view, { text });
  expect(marked(view)).toBe(after);
});

it("keeps the annotations of a deletion", () => {
  const own = Annotation.define<string>();
  view = mount("text\n- ‸b\n- c");
  const { head } = view.state.selection.main;
  const tr = view.state.update({
    changes: { from: head, to: head + 1 },
    userEvent: "delete.forward",
    annotations: [Transaction.addToHistory.of(false), own.of("x")],
  });
  expect(tr.newDoc.toString()).toBe("text\n\n- \n- c");
  expect([tr.annotation(Transaction.addToHistory), tr.annotation(own), tr.isUserEvent("delete")]).toEqual([false, "x", true]);
});
