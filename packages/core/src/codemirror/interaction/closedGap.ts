/**
 * The empty lines that went with the last text of an item: no item can start
 * with one, so what is under it moves up to stay in it. They come back when
 * the line has text again, or is no item any more. Without them, the block
 * below would go on from that text.
 */

import { type EditorState, StateField, type Text, type Transaction } from "@codemirror/state";

import { readSpan } from "../structure/read";

interface Gap {
  /** The end of the item's line. */
  at: number;
  /** The empty lines, with the breaks in front of them. */
  lines: Text;
}

export const closedGap = StateField.define<Gap | null>({
  create: () => null,
  update(gap, tr) {
    if (!tr.docChanged) return gap;
    const taken = gapTaken(tr);
    if (taken || !gap) return taken;
    const line = tr.newDoc.lineAt(tr.changes.mapPos(gap.at, -1));
    return isEmptyItem(line.text) ? { ...gap, at: line.to } : null;
  },
});

const isEmptyItem = (text: string): boolean => /^[\s>]*(?:(?:[-*+]|\d{1,9}[.)])(?:[\s>]+|$))+$/.test(text);
const isBlank = (text: string): boolean => /^[\s>]*$/.test(text);

/** The empty lines `tr` takes together with all the text of an item, or with
 *  what it puts a marker in place of. */
function gapTaken({ startState: { doc }, newDoc, changes }: Transaction): Gap | null {
  let gap: Gap | null = null;
  changes.iterChanges((from, to, _fromB, at, inserted) => {
    // Moving the numbers of a long list makes a change for each item.
    if (inserted.lines > 1 || doc.slice(from, to).lines === 1) return;
    const line = newDoc.lineAt(at);
    if (at !== line.to || !isEmptyItem(line.text)) return;
    let above = doc.lineAt(to);
    while (above.from > from && isBlank(above.text)) above = doc.line(above.number - 1);
    if (above.to < to && !isBlank(doc.sliceString(Math.max(from, above.from), above.to))) gap = { at, lines: doc.slice(above.to, to) };
  });
  return gap;
}

/** Whether the item that starts on the line `at` ends holds the next line. */
function holdsBelow(state: EditorState, at: number): boolean {
  const { number } = state.doc.lineAt(at);
  if (number === state.doc.lines) return false;
  const [line, below] = readSpan(state, number, number + 1).lines;
  return [...line.marks].some((item) => below.containers.includes(item) && !below.marks.has(item));
}

/** The empty lines `tr` brings back, in the note it leaves. */
export function gapReopened({ startState, changes, newDoc }: Transaction): { from: number; insert: Text } | null {
  const gap = startState.field(closedGap, false);
  if (!gap || !changes.touchesRange(gap.at) || !holdsBelow(startState, gap.at)) return null;
  const from = changes.mapPos(gap.at, 1);
  const line = newDoc.lineAt(from);
  // The edit can end in an empty line of its own, as in front of a table.
  const isParted = line.from > changes.mapPos(gap.at, -1) && isBlank(line.text);
  const isApart = isParted || (line.number < newDoc.lines && isBlank(newDoc.line(line.number + 1).text));
  return line.to === from && !isApart && !isEmptyItem(line.text) ? { from, insert: gap.lines } : null;
}
