// @vitest-environment jsdom
import { history, redo, undo } from "@codemirror/commands";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { formatCommands } from "./formatCommands";

type Toggle = (view: EditorView) => boolean;

const TOGGLES: [string, Toggle][] = [
  ["bold", formatCommands.toggleBold],
  ["italic", formatCommands.toggleItalic],
  ["code", formatCommands.toggleInlineCode],
];

const CASES: { name: string; doc: string; anchor: number; head: number }[] = [
  { name: "the content of a bold span", doc: "**ab**", anchor: 2, head: 4 },
  { name: "the content, selected backwards", doc: "**ab**", anchor: 4, head: 2 },
  { name: "a caret inside a bold span", doc: "x **ab** y", anchor: 5, head: 5 },
  { name: "a word in prose", doc: "one two three", anchor: 4, head: 7 },
  { name: "an italic span", doc: "*a*", anchor: 1, head: 2 },
  { name: "a code span with backticks inside", doc: "`` a`b ``", anchor: 3, head: 6 },
  { name: "two lines", doc: "**a**\n**b**", anchor: 2, head: 9 },
  { name: "two prose lines", doc: "one\ntwo", anchor: 0, head: 7 },
  { name: "text reaching into a bold span", doc: "a**bc**d", anchor: 0, head: 4 },
  { name: "text reaching into a bold span, backwards", doc: "a**bc**d", anchor: 4, head: 0 },
  { name: "the whole line of a list item", doc: "- one two", anchor: 0, head: 9 },
];

function selection(view: EditorView) {
  return view.state.selection.ranges.map((r) => ({ anchor: r.anchor, head: r.head }));
}

describe("format toggles: undo and redo restore the text and a usable selection", () => {
  afterEach(destroyEditors);

  for (const [toggleName, toggle] of TOGGLES) {
    for (const c of CASES) {
      it(`${toggleName} on ${c.name}`, () => {
        const view = makeEditor(c.doc, 0, [history()]);
        view.dispatch({ selection: EditorSelection.range(c.anchor, c.head) });
        const before = { doc: text(view), sel: selection(view) };

        toggle(view);
        const after = { doc: text(view), sel: selection(view) };

        undo(view);
        expect({ doc: text(view), sel: selection(view) }).toEqual(before);
        redo(view);
        // A caret between two markers just inserted cannot be mapped back
        // there: CodeMirror's redo puts it after both, as for auto-closed
        // brackets. The text still comes back exactly.
        const insertedEmptyPair = c.anchor === c.head && after.doc.length > before.doc.length;
        if (insertedEmptyPair) expect(text(view)).toBe(after.doc);
        else expect({ doc: text(view), sel: selection(view) }).toEqual(after);

        const { from, to } = view.state.selection.main;
        expect(from).toBeLessThanOrEqual(to);
        expect(() => view.dispatch(view.state.replaceSelection("Z"))).not.toThrow();
      });
    }
  }
});
