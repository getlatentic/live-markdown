/** Writes a changed form into the note, as the smallest change of its text. */

import { type EditorState, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { fencedText, linePrefix, withPrefix } from "../core/fenceBlocks";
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

export function writeForm(view: EditorView, block: FormBlock, source: string, userEvent: string): void {
  const { doc } = view.state;
  const opener = doc.lineAt(block.from);
  const from = opener.to;
  const text = doc.sliceString(from, doc.lineAt(block.to).from);
  const prefix = linePrefix(opener.text);
  const lines = source === "" ? [] : source.split("\n").map((line) => withPrefix(line, prefix));
  const change = textChange(text, ["", ...lines, ""].join("\n"));
  if (!change) return;
  view.dispatch({
    changes: { from: from + change.from, to: from + change.to, insert: Text.of(change.insert.split("\n")) },
    userEvent,
    // The guards of typed text are about the caret, which is not here.
    filter: false,
  });
}
