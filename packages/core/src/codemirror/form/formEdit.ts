/** Writes a changed form into the note, as the smallest change of its text. */

import { type EditorState, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { fencedText, linePrefix } from "../core/fenceBlocks";
import { fencedCodeAt } from "../format/blocksAround";

/** The lines of a form's block. In a list item or a quote each has its prefix. */
export interface FormBlock {
  readonly from: number;
  readonly to: number;
}

/** The block of the form drawn from `lineStart` on. */
export function formBlockAt(state: EditorState, lineStart: number): FormBlock | null {
  const line = state.doc.lineAt(lineStart);
  const fence = fencedCodeAt(state, line.from + linePrefix(line.text).length);
  return fence && { from: line.from, to: fence.to };
}

export function formSource(state: EditorState, { from, to }: FormBlock): string {
  const opener = state.doc.lineAt(from);
  return fencedText(state, opener.to, state.doc.lineAt(to).from, linePrefix(opener.text));
}

function sameLength(a: string, b: string, max: number, at: (text: string, i: number) => string): number {
  let same = 0;
  while (same < max && at(a, same) === at(b, same)) same++;
  return same;
}

export function writeForm(view: EditorView, block: FormBlock, source: string, userEvent: string): void {
  const { doc } = view.state;
  const opener = doc.lineAt(block.from);
  const from = opener.to;
  const text = doc.sliceString(from, doc.lineAt(block.to).from);
  const prefix = linePrefix(opener.text);
  const lines = source === "" ? [] : source.split("\n").map((line) => (line === "" ? prefix.trimEnd() : prefix + line));
  const written = ["", ...lines, ""].join("\n");
  if (written === text) return;
  const shorter = Math.min(written.length, text.length);
  const start = sameLength(text, written, shorter, (all, i) => all[i]);
  const end = sameLength(text, written, shorter - start, (all, i) => all[all.length - 1 - i]);
  view.dispatch({
    changes: { from: from + start, to: from + text.length - end, insert: Text.of(written.slice(start, written.length - end).split("\n")) },
    userEvent,
    // The guards of typed text are about the caret, which is not here.
    filter: false,
  });
}
