/**
 * HTML goes on until an empty line. An edit that takes the empty line under a
 * drawn line of HTML, or the item that ended it, would make the line below
 * more of it, and the tags would show. An empty line is put between them.
 */

import type { SyntaxNode } from "@lezer/common";
import { ChangeSet, type ChangeSpec, EditorSelection, EditorState, type Transaction, type TransactionSpec } from "@codemirror/state";

import { htmlBlockOn, isDrawnHtmlEnd } from "../core/drawnWholeLine";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { treeAt } from "../core/treeAt";

/** Text the user puts in under HTML can be meant as more of it. */
const PUTS_TEXT = ["input.type", "input.paste"];
const BEHIND_MARKERS = /^(?:[\s>]|[-*+] |\d+[.)] |#+ |\[.\] )*$/;

const HOLDS_BLOCKS = /^(?:BulletList|OrderedList|Blockquote|ListItem)$/;

interface Span {
  from: number;
  to: number;
}

/** Whether `tr` changes line breaks or markers: any other edit leaves the
 *  lines around it in their blocks. */
function changesBlocks({ startState: { doc }, changes }: Transaction): boolean {
  let found = false;
  changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    // An edit can number thousands of items.
    if (found) return;
    const line = doc.lineAt(from);
    found = inserted.lines > 1 || to > line.to || BEHIND_MARKERS.test(doc.sliceString(line.from, from));
  });
  return found;
}

/** An item has no longer number. */
const MOST_DIGITS = 9;
const isNumber = (text: string): boolean => text.length <= MOST_DIGITS && /^\d+$/.test(text);

/** The drawn lines of HTML in the items and other blocks that `tr` changes, and
 *  right beside them. */
function htmlAround({ startState: state, changes }: Transaction): Span[] {
  const { doc } = state;
  let [first, last, count] = [doc.length, 0, 0];
  changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    // An item's new number leaves it an item. An edit can change thousands.
    if (isNumber(inserted.toString()) && to - from <= MOST_DIGITS && isNumber(state.sliceDoc(from, to))) return;
    count += 1;
    first = Math.min(first, from);
    last = Math.max(last, to);
  });
  if (count === 0) return [];
  const changed = doc.lineAt(first);
  const above = doc.lineAt(Math.max(0, changed.from - 1));
  const below = doc.lineAt(Math.min(doc.length, doc.lineAt(last).to + 1));
  const found: Span[] = [];
  // Of a list, a quote or an item whose marker is above the edit, only what the
  // edit is in is read, and none of what it takes. Text holds no HTML block,
  // however long it is.
  const read = (node: SyntaxNode, isWhole: boolean): void => {
    if (node.name === "HTMLBlock") found.push({ from: node.from, to: node.to });
    if (node.parent && !HOLDS_BLOCKS.test(node.name)) return;
    const inWhole = isWhole || (node.name === "ListItem" && node.from >= changed.from);
    let child = inWhole ? node.firstChild : node.childAfter(above.from);
    while (child && (inWhole || child.from <= below.to)) {
      read(child, inWhole);
      const next: SyntaxNode | null = child.nextSibling;
      child = count === 1 && next && next.from >= first && next.to <= last ? node.childAfter(last) : next;
    }
  };
  read(treeAt(state, below.to).topNode, false);
  return found.filter(({ to }) => isDrawnHtmlEnd(state, doc.lineAt(to)));
}

/** Its lines without what they have in front, which goes with the item or the
 *  quote they are in. */
const bare = (html: string): string => html.replace(/\n[\s>]*/g, "\n");

/** Where the HTML from `from` to `to` ends in the note `tr` makes, dropped
 *  elsewhere or not; null where the edit took it. */
function endAfter({ startState, changes, newDoc }: Transaction, from: number, to: number): number | null {
  const html = startState.sliceDoc(from, to);
  const [start, end] = [changes.mapPos(from, 1), changes.mapPos(to, -1)];
  if (bare(newDoc.sliceString(start, end)) === bare(html)) return end;
  let found: number | null = null;
  changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
    const at = inserted.toString().indexOf(html);
    if (at >= 0) found = fromB + at + html.length;
  });
  return found;
}

/** The caret moved over the empty line that `tr` takes and `gaps` puts back:
 *  a press that changes nothing is no edit. Null where the note changes. */
function caretMoved(tr: Transaction, gaps: readonly ChangeSpec[]): TransactionSpec | null {
  const { startState: state, changes, scrollIntoView } = tr;
  const { doc, selection: { main } } = state;
  if (!changes.compose(ChangeSet.of(gaps, changes.newLength)).apply(doc).eq(doc)) return null;
  if (!main.empty) return { selection: EditorSelection.cursor(main.from), userEvent: "select", scrollIntoView };
  const line = doc.lineAt(main.head);
  const isDown = tr.isUserEvent("delete.forward") || (main.head === line.to && isDrawnHtmlEnd(state, line));
  let beside = line.number + (isDown ? 1 : -1);
  while (beside > 1 && beside < doc.lines && /^[\s>]*$/.test(doc.line(beside).text)) beside += isDown ? 1 : -1;
  const { from, to } = doc.line(beside);
  return { selection: EditorSelection.cursor(isDown ? (textStartFrom(state, from) ?? from) : to), userEvent: "select", scrollIntoView };
}

export const htmlKept = EditorState.transactionFilter.of((tr: Transaction) => {
  const { startState, newDoc } = tr;
  if (!tr.docChanged || !["input", "delete", "move"].some((event) => tr.isUserEvent(event)) || PUTS_TEXT.some((event) => tr.isUserEvent(event))) return tr;
  if (!markersHidden(startState) || !changesBlocks(tr)) return tr;
  const gaps: ChangeSpec[] = [];
  for (const { from, to } of htmlAround(tr)) {
    const end = endAfter(tr, from, to);
    if (end === null) continue;
    const line = newDoc.lineAt(end);
    if ((htmlBlockOn(tr.state, line)?.to ?? 0) <= line.to) continue;
    const quotes = /^[\s>]*/.exec(newDoc.line(line.number + 1).text)![0].trimEnd();
    gaps.push({ from: line.to, insert: startState.lineBreak + quotes });
  }
  if (gaps.length === 0) return tr;
  return caretMoved(tr, gaps) ?? [tr, { changes: gaps, sequential: true }];
});
