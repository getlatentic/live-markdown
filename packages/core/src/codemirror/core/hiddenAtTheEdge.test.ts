// @vitest-environment jsdom
/**
 * A long line is drawn in part, and nothing hidden may run across the edge of
 * the drawn part: CodeMirror then loses the placeholder that stands for the
 * rest (model/LongLine.tla). Here the edge is put at every place of random
 * lines, and everything the editor's plugins hide is read back.
 */

import type { EditorView } from "@codemirror/view";
import { Decoration, EditorView as View, type DecorationSet } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";

const PIECES = [
  "plain ", "**bold** ", "*it* ", "***both*** ", "~~gone~~ ", "`code` ", "``a`b`` ", "[link](https://example.com/a) ", "[ref][r] ", "![alt](a.png) ",
  "<https://example.com> ", "in[^1] ", "$x^2 + y$ ", "==high== ", "[[note]] ", "[[note|alias]] ", "<b>raw</b> ", "\\*not\\* ", "a &amp; b ", "**bold [link](u) `c`** ",
];
const LINE_STARTS = ["", "# ", "- ", "- [ ] ", "12. ", "> ", "> - "];
const NOTES = 21;
const NOTE_PIECES = 12;
const GAP = 25;

interface Range {
  readonly from: number;
  readonly to: number;
}

/** Numbers that look random and are the same on every run. */
function random(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return (state >>> 16) % below;
  };
}

function note(seed: number): string {
  const pick = random(seed + 1);
  const pieces = Array.from({ length: NOTE_PIECES }, () => PIECES[pick(PIECES.length)]);
  return `${LINE_STARTS[seed % LINE_STARTS.length]}${pieces.join("")}end`;
}

/** Draw `view` as if only `drawn` of its text were: the plugins build again. */
function drawOnly(view: EditorView, drawn: readonly Range[]): void {
  Object.defineProperty(view, "visibleRanges", { configurable: true, get: () => drawn });
  const { length } = view.state.doc;
  view.dispatch({ changes: { from: length, insert: "\n" } });
  view.dispatch({ changes: { from: length, to: length + 1 } });
}

/** What the plugins hide or draw something else for. A state field's are left
 *  out: CodeMirror knows them when it picks the edge. */
function hiddenByPlugins(view: EditorView): Range[] {
  const found: Range[] = [];
  for (const source of view.state.facet(View.decorations)) {
    if (typeof source !== "function") continue;
    const set: DecorationSet = source(view) ?? Decoration.none;
    for (const at = set.iter(); at.value; at.next()) if (at.value.point && at.to > at.from) found.push({ from: at.from, to: at.to });
  }
  return found;
}

let editor: MarkdownEditor | null = null;

afterEach(() => editor?.destroy());

it.each(Array.from({ length: NOTES }, (_, seed) => seed))("nothing hidden runs across the edge, wherever it is, in note %i", (seed) => {
  const line = note(seed);
  editor = createMarkdownEditor(document.createElement("div"), { value: `${line}\n\n[r]: https://example.com`, onChange: () => {} });
  const { view } = editor;
  const { length } = view.state.doc;
  drawOnly(view, [{ from: 0, to: length }]);
  const hidden = hiddenByPlugins(view).length;
  expect(hidden).toBeGreaterThan(3);
  for (let edge = 1; edge + GAP < line.length; edge++) {
    const gap = { from: edge, to: edge + GAP };
    drawOnly(view, [{ from: 0, to: gap.from }, { from: gap.to, to: length }]);
    const crossing = hiddenByPlugins(view).filter(({ from, to }) => [gap.from, gap.to].some((at) => from < at && at < to));
    expect(crossing.map(({ from, to }) => `${line.slice(from, to)} across ${edge}`)).toEqual([]);
  }
});
