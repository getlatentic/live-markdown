/** Every edit a person makes leaves what is below it as it reads
 *  (`structure/contentsKept.ts`). The keys that move items see to it
 *  themselves. */

import { EditorState, type Extension, type Transaction } from "@codemirror/state";

import { PUT_BACK } from "../clipboard/copiedFrom";
import { markersHidden } from "../core/markersHidden";
import { contentsKept } from "../structure/contentsKept";
import { closedGap, gapReopened } from "./closedGap";

const EDITS = ["input", "delete", "move.drop"];
/** Of those, the ones that take a line out of its item, or put it back. */
const MOVES = [PUT_BACK, "delete.dedent", "input.indent", "input.type.compose", "input.paste.verbatim"];

const isEdit = (tr: Transaction): boolean => EDITS.some((event) => tr.isUserEvent(event)) && !MOVES.some((event) => tr.isUserEvent(event));

const START = /^(?:[\s>]|(?:[-*+]|\d+[.)])[ \t]+)*(?:#+ |`{3,}|~{3,})?/;

/** What a line starts with, and whether text follows. */
function start(text: string): string {
  const [markers] = START.exec(text)!;
  const rest = text.slice(markers.length).trim();
  // A sign alone is a marker till text follows it.
  return markers + (/^(?:[-*+]|#+|\d+[.)])?$/.test(rest) ? rest : "text");
}

/** An edit within a line that leaves its start, which no other line reads. */
function staysInLine(tr: Transaction): boolean {
  let [from, to, fromB, toB] = [-1, 0, 0, 0];
  tr.changes.iterChangedRanges((a, b, c, d) => {
    if (from < 0) [from, fromB] = [a, c];
    [to, toB] = [b, d];
  });
  const [line, now] = [tr.startState.doc.lineAt(from), tr.newDoc.lineAt(fromB)];
  return line.to >= to && now.to >= toB && start(line.text) === start(now.text);
}

const keepsContents = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !isEdit(tr) || tr.startState.selection.ranges.length > 1 || !markersHidden(tr.startState) || staysInLine(tr)) return tr;
  const gap = gapReopened(tr);
  const opened = gap && tr.state.changes(gap);
  const edit = opened ? tr.changes.compose(opened) : tr.changes;
  const after = opened ? tr.state.update({ changes: opened, filter: false }).state : tr.state;
  // The empty lines go behind the caret.
  const selection = opened ? tr.newSelection.map(opened, -1) : tr.newSelection;
  const kept = contentsKept(tr.startState, edit, after, { caret: selection.main.head, keepsIndent: tr.isUserEvent("input.paste") });
  const then = opened && kept ? opened.compose(kept) : (kept ?? opened);
  return then ? [tr, { changes: then, selection: kept ? selection.map(kept, 1) : selection, sequential: true }] : tr;
});

export const contentsGuard: Extension = [closedGap, keepsContents];
