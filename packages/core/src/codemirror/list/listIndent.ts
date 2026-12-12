/**
 * List indent / outdent on Tab / Shift-Tab.
 *
 * Tab nests the current list item one level under its preceding sibling;
 * Shift-Tab promotes it one level. The step is the *parent's marker width*
 * (3 columns under `1. `, 2 under `- `), never a fixed unit — that's what lets
 * CommonMark parse the result as a real sublist; a naive two-space indent
 * mis-nests ordered items. A freshly nested ordered item is renumbered to `1`
 * so its sublist renders from one (the decoration plugin renumbers the rest by
 * position); an outdented one is numbered after the item it lands under.
 *
 * Items, their siblings and their parents come from the syntax tree, so a code
 * block inside an item, inline code at the caret, or a quote around the list
 * changes nothing about where an item sits. Spaces go in or out right before
 * the marker, after any quote prefix.
 *
 * Both commands are gated on the caret sitting in a list line, so anywhere else
 * — prose, a fenced code block — they return false and Tab keeps its normal
 * behaviour rather than hijacking focus or inserting a stray indent.
 */

import { type ChangeSpec, countColumn, EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

import { ChangeMapper } from "../core/changeMapper";
import { lineStructure } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { type Before, type ItemNode, itemAfter, itemBefore, itemMarkedAt, itemNumber, markOf, numberAfterPrevious } from "./itemNumbers";
import { endsBefore, firstOfListAfter, furtherLinesUnderText, numbersJoiningAfter, numbersLeftBehind } from "./outdentNumbers";
import { newItemNumbers } from "./newItemNumbers";
import { shiftItemLines, shiftLines, TAB, textColumn, type TextMove, textMove } from "./itemLines";
import { spaceKeepingOut } from "./keptOutside";

/** The parts of a syntax node the list commands read. */
type NodeLike = ItemNode & {
  readonly parent: NodeLike | null;
  readonly prevSibling: NodeLike | null;
  readonly lastChild: NodeLike | null;
  getChild(type: string): NodeLike | null;
};


/** A list item starting on a line: its node, and where its marker stands. */
interface Item {
  node: NodeLike;
  line: Line;
  markFrom: number;
  ordered: boolean;
}

/** The outermost list item `line` starts, or null when the line starts
 *  none (prose, a further line of an item, code). In `- - a` the line
 *  moves with the outer item, which holds the inner one. */
function itemOn(state: EditorState, line: Line): Item | null {
  const structure = lineStructure(state, line);
  if (structure.inCode || !structure.list) return null;
  let found: NodeLike | null = null;
  for (let node: NodeLike | null = treeAt(state, structure.list.markFrom).resolveInner(structure.list.markFrom, 1); node; node = node.parent) {
    // A top-level item's node can start at the line's indent, before its
    // marker: an item is the line's when its marker is on the line.
    const mark = node.name === "ListItem" ? node.getChild("ListMark") : null;
    if (mark && mark.from >= line.from && mark.from <= structure.list.markFrom) found = node;
  }
  if (!found) return null;
  const markFrom = found.getChild("ListMark")!.from;
  return { node: found, line, markFrom, ordered: found.parent?.name === "OrderedList" };
}

/** The column `pos` stands at on its line. */
function columnAt(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  return countColumn(line.text, TAB, pos - line.from);
}

/** The column of an item's marker on its line. */
function markColumn(state: EditorState, item: NodeLike): number {
  return columnAt(state, item.getChild("ListMark")?.from ?? item.from);
}

const LISTS = new Set(["BulletList", "OrderedList"]);

/** The item to nest under: the previous item of the same list, or, for the
 *  first item of a list that directly follows another (`- one` then
 *  `1. two`), the last item of that list. */
function previousItem(node: NodeLike): NodeLike | null {
  for (let sibling = node.prevSibling; sibling; sibling = sibling.prevSibling) {
    if (sibling.name === "ListItem") return sibling;
  }
  let before = node.parent?.prevSibling ?? null;
  while (before?.name === "QuoteMark") before = before.prevSibling;
  return before && LISTS.has(before.name) && before.lastChild?.name === "ListItem" ? before.lastChild : null;
}

/** The item this one's list is nested in, or null at the top level. */
function parentItem(node: NodeLike): NodeLike | null {
  const outer = node.parent?.parent ?? null;
  return outer?.name === "ListItem" ? outer : null;
}

/** A change to the indent and number in front of an item's marker. */
type MarkerChange = { from: number; to?: number; insert?: string };

/** Where, in `line`, the marks of the quotes `item` stands in end: the
 *  line's start for an item in no quote. A list marker may stand in front
 *  of them, as in `- > - a`. */
function quoteMarksEnd(state: EditorState, item: NodeLike, line: Line): number {
  let depth = 0;
  for (let node = item.parent; node; node = node.parent) if (node.name === "Blockquote") depth += 1;
  let end = line.from;
  let seen = 0;
  treeAt(state, line.from).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      if (node.name !== "QuoteMark" || node.from < line.from || seen === depth) return;
      seen += 1;
      end = node.to;
    },
  });
  return end - line.from;
}

/** The column the quote's content starts at in `text`, whose quote marks
 *  end at `marksEnd`. A mark takes one column after it as its own, a column
 *  of a tab included. */
function quoteContentColumn(text: string, marksEnd: number): number {
  if (marksEnd === 0) return 0;
  const next = text[marksEnd];
  return countColumn(text, TAB, marksEnd) + (next === " " || next === "\t" ? 1 : 0);
}

/** The column `item`'s text starts at, counted from its quote's content. */
function textColumnInQuote(state: EditorState, item: NodeLike): number {
  const markEnd = item.getChild("ListMark")?.to ?? item.from;
  const line = state.doc.lineAt(markEnd);
  return textColumn(line.text, markEnd - line.from) - quoteContentColumn(line.text, quoteMarksEnd(state, item, line));
}

/** `placed` holds the marker column each item indented before this one
 *  lands at: an item after one of them lands beside it. */
function indentChange(state: EditorState, item: Item, placed: Map<number, number>): MarkerChange | null {
  const sibling = previousItem(item.node);
  if (!sibling) return null; // first item at its level — can't nest
  const target = placed.get(sibling.from) ?? textColumnInQuote(state, sibling);
  placed.set(item.node.from, target);
  const marksEnd = quoteMarksEnd(state, item.node, item.line);
  const before = item.line.text.slice(0, item.markFrom - item.line.from);
  const after = item.line.text.slice(item.markFrom - item.line.from);
  // Where the marker stands, from the quote's content, once `added` is in.
  const standsAt = (added: string) => countColumn(before + added + after, TAB, before.length + added.length) - quoteContentColumn(before + added + after, marksEnd);
  if (standsAt("") >= target) return null;
  let spaces = " ".repeat(target - standsAt(""));
  // After a mark written without its space, the first space is the mark's.
  if (standsAt(spaces) < target) spaces += " ";
  if (!item.ordered) return { from: item.markFrom, insert: spaces };
  // Rewrite the indent and the leading number together so a new sublist
  // starts at `1`; the moved items are then numbered where they landed.
  const digits = /^\d+/.exec(state.sliceDoc(item.markFrom, item.line.to))?.[0] ?? "";
  return { from: item.markFrom, to: item.markFrom + digits.length, insert: `${spaces}1` };
}

/**
 * How `change` to the marker of `item`, ending at `markEnd`, moves its
 * text (`textMove`). Moved at the margin, the text keeps clear of the line
 * after its list (`spaceKeepingOut`); null where it cannot, and the item
 * stays.
 */
function movedText(state: EditorState, item: Item, markEnd: number, change: MarkerChange, atMargin: boolean): TextMove | null {
  const move = textMove({ from: item.line.from, text: item.line.text }, markEnd, change);
  if (!atMargin || move.gap || state.sliceDoc(markEnd, item.line.to).trim() === "") return move;
  const oldText = textColumn(item.line.text, markEnd - item.line.from);
  const line = { markEnd, markEndColumn: columnAt(state, markEnd) + move.markShift, textColumn: oldText + move.shift };
  const kept = spaceKeepingOut(state, item.node.parent?.to ?? item.node.to, line, oldText);
  if (kept === "blocked") return null;
  return kept ? { ...move, shift: kept.shift, gap: kept.change } : move;
}

function outdentChange(state: EditorState, item: Item): MarkerChange | null {
  const parent = parentItem(item.node);
  // Out of the parent item to its own marker's column; at the top level, back
  // to where the line's container (a quote, or the margin) starts.
  const quote = lineStructure(state, item.line).quote;
  const target = parent ? markColumn(state, parent) : quote ? columnAt(state, quote.markTo) : 0;
  const column = columnAt(state, item.markFrom);
  if (target >= column) return null;
  const before = state.sliceDoc(item.line.from, item.markFrom);
  const spacesFrom = item.line.from + before.trimEnd().length;
  const kept = columnAt(state, spacesFrom);
  if (kept > target) return null;
  // Spaces alone: take the ones nearest the marker, so a caret among the
  // rest stays put. A tab spans columns, so the indent is written again.
  if (!before.slice(spacesFrom - item.line.from).includes("\t")) return { from: item.markFrom - (column - target), to: item.markFrom };
  return { from: spacesFrom, to: item.markFrom, insert: " ".repeat(target - kept) };
}

function changeListIndent(view: EditorView, dir: "indent" | "outdent"): boolean {
  const { state } = view;
  const range = state.selection.main;
  if (!itemOn(state, state.doc.lineAt(range.from))) return false;

  const changes: ChangeSpec[] = [];
  // The moved ordered items' markers, and those of indented items, whose
  // digits Tab rewrites as `1`.
  const movedOrdered: number[] = [];
  const indentedOrdered: number[] = [];
  const indentedFrom: number[] = [];
  // The ordered list after the one an outdented item leaves, which it joins.
  const joiningOrdered: number[] = [];
  const lastOutOf = new Map<number, { node: NodeLike; column: number; gained: boolean }>();
  const indented: ItemNode[] = [];
  const outdented: { node: NodeLike; textColumn: number; shift: number; restShift: number }[] = [];
  const firstLine = state.doc.lineAt(range.from).number;
  const lastLine = state.doc.lineAt(range.to).number;
  // An item moves with everything in it, so an item inside one that moves
  // is not moved again.
  let movedTo = -1;
  let firstMoved: ItemNode | null = null;
  const placed = new Map<number, number>();
  for (let n = firstLine; n <= lastLine; n++) {
    const item = itemOn(state, state.doc.line(n));
    if (!item || item.markFrom < movedTo) continue;
    const change = dir === "indent" ? indentChange(state, item, placed) : outdentChange(state, item);
    if (!change) continue;
    firstMoved ??= item.node as unknown as ItemNode;
    const markEnd = item.node.getChild("ListMark")?.to ?? item.markFrom;
    const moved = { ...item, textColumn: textColumn(item.line.text, markEnd - item.line.from) };
    const text = movedText(state, item, markEnd, change, dir === "outdent" && !parentItem(item.node));
    if (!text) continue;
    const { shift, markShift, gap } = text;
    changes.push(change, ...(gap ? [gap] : []), ...shiftItemLines(state, moved, shift, markShift));
    movedTo = item.node.to;
    const outdentedText = moved.textColumn + shift;
    if (dir === "indent" && item.ordered && change.to !== undefined) {
      indentedOrdered.push(change.to);
      indentedFrom.push(item.markFrom);
    }
    if (dir === "indent") indented.push(item.node as unknown as ItemNode);
    if (dir === "outdent" && item.ordered) movedOrdered.push(item.markFrom);
    const joining = dir === "outdent" && item.ordered ? listJoinedAfter(item.node) : null;
    if (joining !== null && !joiningOrdered.includes(joining)) joiningOrdered.push(joining);
    if (dir === "outdent") {
      const rest = restKeptNested(state, item.node, outdentedText, state.doc.line(lastLine).to);
      changes.push(...rest.changes);
      // The parent's later content goes under the last item moved out of it.
      const parent = parentItem(item.node);
      if (parent) lastOutOf.set(parent.from, { node: item.node, column: outdentedText, gained: rest.changes.length > 0 });
      outdented.push({ node: item.node, textColumn: outdentedText, shift, restShift: rest.shift });
    }
  }
  for (const { node, column, gained } of lastOutOf.values()) changes.push(...parentRestKeptUnder(state, node, column, gained, state.doc.line(lastLine).to));
  const moves = state.changes(changes);
  const leftBehind = numbersLeftBehind(state, outdented);
  changes.push(...leftBehind.changes);
  movedOrdered.push(...itemsLeftAfter(state, indented));
  // Still consume Tab inside a list when nothing moves (first item, or top-level
  // outdent), so it never drops a literal tab into the list.
  if (changes.length === 0) return true;

  const userEvent = dir === "indent" ? "input.indent" : "delete.dedent";
  // Number the moved items in the document they were moved into, then the
  // items the move made out of text.
  const shifted = state.update({ changes });
  const toPlaced = new ChangeMapper(moves);
  const toNumbered = new ChangeMapper(shifted.changes);
  const keptItems = leftBehind.marks.map((mark) => ({ placedMark: toPlaced.mapPos(mark, 1), numberedMark: toNumbered.mapPos(mark, 1) }));
  const underText = furtherLinesUnderText(state.update({ changes: moves }).state, shifted.state, keptItems);
  const kept = shifted.state.update({ changes: underText });
  const set = shifted.changes.compose(kept.changes);
  const moved = kept.state;
  const mapper = new ChangeMapper(set);
  const outdentedMarkers = [...new Set(movedOrdered)].map((pos) => mapper.mapPos(pos, 1));
  const indentedMarkers = indentedOrdered.map((digitsEnd) => mapper.mapPos(digitsEnd, -1) - 1);
  const markers = [...outdentedMarkers, ...indentedMarkers].sort((a, b) => a - b);
  // Each moved item before the key; Tab writes them all 1.
  const before = (mark: number): Before => {
    const item = itemMarkedAt(state, mark);
    const around = (other: ItemNode | null) => (other ? mapper.mapPos(markOf(other), 1) : null);
    return { number: numberAt(state, mark), previous: around(item && itemBefore(item)), next: around(item && itemAfter(item)) };
  };
  const was = new Map<number, Before>();
  [...new Set(movedOrdered)].forEach((pos, i) => was.set(outdentedMarkers[i], before(pos)));
  indentedFrom.forEach((mark, i) => was.set(indentedMarkers[i], before(mark)));
  const joinStarts = new Set(joiningOrdered.map((pos) => mapper.mapPos(pos, 1)));
  const numbers = markers.length > 0 ? numberAfterPrevious(moved, treeAt(moved, markers[markers.length - 1]), markers, was, joinStarts) : [];
  const numbered = moved.update({ changes: numbers, selection: caretAfterNumber(moved, numbers) });
  const fresh = firstMoved ? newItemNumbers(state, set.compose(numbered.changes), numbered.state, firstMoved) : [];
  const freshened = numbered.state.update({ changes: fresh });
  const toFreshened = set.compose(numbered.changes).compose(freshened.changes);
  const joined = joiningOrdered.flatMap((pos) => numbersJoining(freshened.state, toFreshened.mapPos(pos, 1)));
  view.dispatch(
    { changes, scrollIntoView: true, userEvent },
    { changes: underText, sequential: true },
    { changes: numbers, selection: numbered.selection, sequential: true },
    { changes: fresh, sequential: true },
    { changes: joined, sequential: true },
  );
  return true;
}

/** The lines after an outdented `item`'s list in its parent, moved in by
 *  as far as its marker takes its text, now at `column`, past the
 *  parent's: they become the moved item's, as under a parent of any width.
 *  None move where they start in the selection up to `selectedTo`, or
 *  past the empty line that ends an empty `item`, unless it `gained` the
 *  items after it, which carry it past that line. */
function parentRestKeptUnder(state: EditorState, item: NodeLike, column: number, gained: boolean, selectedTo: number): ChangeSpec[] {
  const parent = parentItem(item);
  let block = item.parent?.nextSibling ?? null;
  while (block?.name === "QuoteMark") block = block.nextSibling;
  if (!parent || !block || block.from <= selectedTo || (!gained && endsBefore(state, item, block.from))) return [];
  const markEnd = parent.getChild("ListMark")!.to;
  const line = state.doc.lineAt(markEnd);
  const parentText = textColumn(line.text, markEnd - line.from);
  const quotes = (line.text.slice(0, markEnd - line.from).match(/>/g) ?? []).length;
  const markColumn = countColumn(line.text.slice(0, parent.getChild("ListMark")!.from - line.from), TAB);
  const run = { first: state.doc.lineAt(block.from).number, last: state.doc.lineAt(parent.to).number, quotes, markColumn, textColumn: parentText };
  return column > parentText ? shiftLines(state, run, column - parentText) : [];
}

/** The number of the ordered marker at `mark`. */
function numberAt(state: EditorState, mark: number): number | null {
  const digits = /^\d+/.exec(state.sliceDoc(mark, state.doc.lineAt(mark).to));
  return digits ? Number(digits[0]) : null;
}

/** The marker of the first item of the ordered list right after the list
 *  an outdented `item` moves out to, which can now follow it in its list. */
function listJoinedAfter(item: NodeLike): number | null {
  const first = firstOfListAfter((parentItem(item)?.parent ?? null) as ItemNode | null);
  return first ? markOf(first) : null;
}

/** The numbers of the list whose first item is marked at `pos` of `state`,
 *  where the tree shows that item following another in its list. */
function numbersJoining(state: EditorState, pos: number): ChangeSpec[] {
  const first = itemMarkedAt(state, pos);
  const before = first && itemBefore(first);
  return first && before ? numbersJoiningAfter(state, first, before) : [];
}

/** The items after an outdented `item` in its list, which its marker,
 *  wider than its parent's, leaves left of its text at `column`, moved in
 *  to that column: they stay a level under it, as under a parent of any
 *  width, each as far as it stands left of it. None move where it had no
 *  parent, whose level then stays, where the next item opens empty, where
 *  `item` is empty and ends at an empty line before it, or where it is
 *  selected up to `selectedTo` and moves itself. How far they move, and the changes. */
function restKeptNested(state: EditorState, item: NodeLike, column: number, selectedTo: number): { changes: ChangeSpec[]; shift: number } {
  const first = itemAfter(item);
  // An item that opens empty cannot start a list under the moved item's text.
  const content = first?.firstChild?.nextSibling;
  const opensList = first !== null && content != null && state.doc.lineAt(content.from).number === state.doc.lineAt(markOf(first)).number;
  if (!first || !parentItem(item) || !opensList || markOf(first) <= selectedTo || endsBefore(state, item, markOf(first))) return { changes: [], shift: 0 };
  const changes: ChangeSpec[] = [];
  for (let next: ItemNode | null = first; next; next = itemAfter(next)) {
    const shift = column - markColumn(state, next);
    if (shift <= 0) continue;
    const markFrom = markOf(next);
    const line = state.doc.lineAt(markFrom);
    const markEnd = next.getChild("ListMark")!.to;
    const change = { from: markFrom, insert: " ".repeat(shift) };
    const moved = textMove({ from: line.from, text: line.text }, markEnd, change);
    const lines = { node: next, line, markFrom, textColumn: textColumn(line.text, markEnd - line.from) };
    changes.push(change, ...(moved.gap ? [moved.gap] : []), ...shiftItemLines(state, lines, moved.shift, moved.markShift));
  }
  return { changes, shift: Math.max(0, column - markColumn(state, first)) };
}

/** The markers of the ordered items that follow indented items in their
 *  list and stay: they count on from the item before the indented ones.
 *  A list whose every item is indented leaves the lists either side to
 *  join, and the one after counts on. In a list that repeats one number,
 *  they keep it. */
function itemsLeftAfter(state: EditorState, indented: readonly ItemNode[]): number[] {
  const moved = new Set(indented.map((item) => item.from));
  const markers: number[] = [];
  // Each list is read once: whether all its items moved.
  const seen = new Set<number>();
  for (const item of indented) {
    if (item.parent?.name === "OrderedList") markers.push(...countingOn(state, item, itemAfter(item), moved));
    const list = item.parent;
    if (!list || seen.has(list.from)) continue;
    seen.add(list.from);
    if (listItems(list).some((other) => !moved.has(other.from))) continue;
    const after = listAfter(list);
    if (after) markers.push(...countingOn(state, null, after.firstChild, moved));
  }
  return markers;
}

/** The markers of `first` and the items after it that count on from
 *  `before`, each one more than the one before it, up to a moved item. */
function countingOn(state: EditorState, before: ItemNode | null, first: ItemNode | null, moved: ReadonlySet<number>): number[] {
  const markers: number[] = [];
  let last = before;
  for (let next = first; next && !moved.has(next.from); next = itemAfter(next)) {
    const mark = next.getChild("ListMark");
    const number = itemNumber(state, next);
    if (next.name !== "ListItem" || !mark || (last && (number === null || number !== (itemNumber(state, last) ?? NaN) + 1))) break;
    markers.push(mark.from);
    last = next;
  }
  return markers;
}

function listItems(list: ItemNode): ItemNode[] {
  const items: ItemNode[] = [];
  for (let child = list.firstChild; child; child = child.nextSibling) if (child.name === "ListItem") items.push(child);
  return items;
}

/** The ordered list directly after `list`, past its quote's marks. */
function listAfter(list: ItemNode): ItemNode | null {
  let next = list.nextSibling;
  while (next && next.name === "QuoteMark") next = next.nextSibling;
  return next?.name === "OrderedList" ? next : null;
}

/** A caret inside a number that `numbers` rewrites stays at the number's
 *  end; mapped through the change it would fall to the line's start. */
function caretAfterNumber(state: EditorState, numbers: readonly ChangeSpec[]): EditorSelection | undefined {
  const caret = state.selection.main;
  if (!caret.empty || state.selection.ranges.length > 1) return undefined;
  const set = state.changes(numbers);
  for (const change of numbers as { from: number; to?: number; insert?: string }[]) {
    if (change.to !== undefined && caret.head > change.from && caret.head < change.to && change.insert !== undefined) {
      return EditorSelection.single(set.mapPos(change.from, -1) + change.insert.length);
    }
  }
  return undefined;
}

export const indentListItem: Command = (view) => changeListIndent(view, "indent");
export const outdentListItem: Command = (view) => changeListIndent(view, "outdent");
