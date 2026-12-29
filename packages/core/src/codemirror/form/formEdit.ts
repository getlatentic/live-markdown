/** Writes a changed form into the note, as the smallest change of its text. */

import { type EditorState, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { fencedText, linePrefix, withoutPrefix, withPrefix } from "../core/fenceBlocks";
import { textChange } from "../core/textDiff";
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

const linesOf = (source: string): string[] => (source === "" ? [] : source.split("\n"));

/** The lines of a block with the text `wanted`: those that stay as they are in
 *  the note, however their prefix is written, and the others behind `prefix`. */
function linesWith(text: string, wanted: readonly string[], prefix: string): string[] {
  const written = text.split("\n").slice(1, -1);
  const isKept = (at: number, was: number): boolean => withoutPrefix(written[was], prefix) === wanted[at];
  const shorter = Math.min(written.length, wanted.length);
  let start = 0;
  while (start < shorter && isKept(start, start)) start++;
  let end = 0;
  while (end < shorter - start && isKept(wanted.length - 1 - end, written.length - 1 - end)) end++;
  const changed = wanted.slice(start, wanted.length - end).map((line) => withPrefix(line, prefix));
  return [...written.slice(0, start), ...changed, ...written.slice(written.length - end)];
}

export function writeForm(view: EditorView, block: FormBlock, source: string, userEvent: string): void {
  const { doc } = view.state;
  const opener = doc.lineAt(block.from);
  const from = opener.to;
  const text = doc.sliceString(from, doc.lineAt(block.to).from);
  const change = textChange(text, ["", ...linesWith(text, linesOf(source), linePrefix(opener.text)), ""].join("\n"));
  if (!change) return;
  view.dispatch({
    changes: { from: from + change.from, to: from + change.to, insert: Text.of(change.insert.split("\n")) },
    userEvent,
    // The guards of typed text are about the caret, which is not here.
    filter: false,
  });
}
