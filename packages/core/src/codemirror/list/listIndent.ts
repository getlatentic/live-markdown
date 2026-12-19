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
import { type Before, firstItemOf, type ItemNode, itemAfter, itemBefore, itemMarkedAt, markOf, numberAfterPrevious } from "./itemNumbers";
import { firstOfListAfter, furtherLinesUnderText, numbersJoiningAfter, numbersLeftBehind } from "./outdentNumbers";
import { itemsLeftAfter } from "./indentNumbers";
import { newItemNumbers } from "./newItemNumbers";
import { fenceEndingItem, shiftItemLines, TAB, textColumn, type TextMove, textMove } from "./itemLines";
import { joinsAfterList, joinsEmptyItem, lazyBlockColumn, lineAfter, spaceKeepingOut } from "./keptOutside";
import { parentRestKeptUnder, quoteMeetsParentQuote, restKeptNested } from "./keptUnder";
import { columnAt, markColumn, type NodeLike, parentItem, quoteSpace } from "./listNodes";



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
 * text (`textMove`). Moved out to the end of the list it lands in, at the
 * margin or after its parent, the text keeps clear of the line after that
 * list (`spaceKeepingOut`); null where it cannot, where a quote of the
 * parent would continue one that ends its list, or where a lazy line of
 * the items it takes in at the margin, past those selected up to
 * `selectedTo`, would start a block (`lazyBlockColumn`), and the item stays.
 * An item after the list that moves out with it is not kept out.
 */
function movedText(state: EditorState, item: Item, markEnd: number, change: MarkerChange, outdent: boolean, around: Around): TextMove | null {
  const move = textMove({ from: item.line.from, text: item.line.text }, markEnd, change);
  if (outdent && quoteMeetsParentQuote(state, item.node)) return null;
  const parent = parentItem(item.node);
  if (!outdent || (parent && itemAfter(parent as unknown as ItemNode))) return move;
  const listEnd = (parent ?? item.node).parent?.to ?? item.node.to;
  const oldText = textColumn(item.line.text, markEnd - item.line.from);
  if (!parent && lazyBlockLeft(state, Math.max(item.node.to, around.selectedTo) + 1, listEnd, around.lazy) < oldText + move.shift + 4) return null;
  if ((!parent && siblingTakesLineAfter(state, item, oldText + move.shift, around)) || movingItemAfter(state, listEnd, quotesBefore(state, item), around)) return move;
  if (state.sliceDoc(markEnd, item.line.to).trim() === "") return joinsEmptyItem(state, listEnd, oldText + move.shift, !itemAfter(item.node as unknown as ItemNode), quotesBefore(state, item)) ? null : move;
  const line = { markEnd, markEndColumn: columnAt(state, markEnd) + move.markShift, textColumn: oldText + move.shift };
  const kept = spaceKeepingOut(state, listEnd, line, oldText);
  if (kept === "blocked") return null;
  return kept ? { ...move, shift: kept.shift, gap: kept.change } : move;
}

/** How each of the selected lines' `items` moves out, from the last up,
 *  into `around.moves`. */
function outdentMoves(state: EditorState, items: readonly (Item | null)[], around: Around): void {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const change = item && outdentChange(state, item);
    if (!item || !change) continue;
    const markEnd = item.node.getChild("ListMark")?.to ?? item.markFrom;
    around.moves.set(item.markFrom, movedText(state, item, markEnd, change, true, around));
  }
}

/** The line after the list follows the item after `item`, not this one:
 *  that item stands left of `newText`, so it does not come under the
 *  item's text, or it moves out too, and keeps the line out itself. */
function siblingTakesLineAfter(state: EditorState, item: Item, newText: number, around: Around): boolean {
  const next = itemAfter(item.node as unknown as ItemNode);
  return next !== null && (markColumn(state, next) < newText || around.moves.get(markOf(next)) != null);
}

/** The first line with text after `listEnd` starts an item that moves
 *  out with this key, as `around.moves` has it. */
function movingItemAfter(state: EditorState, listEnd: number, quotes: number, around: Around): boolean {
  const after = listEnd < around.selectedTo ? lineAfter(state, listEnd, quotes) : null;
  return after !== null && after.from <= around.selectedTo && around.moves.get(after.from) != null;
}

/** What an outdent reads around the items it moves: the selection's end,
 *  the lazy lines past it, read once for each run of lines, and how each
 *  selected item moves, by its marker, null where it stays: read from the
 *  last up, as an item may stay or move by whether the next one moves. */
interface Around {
  readonly selectedTo: number;
  readonly lazy: Map<string, number>;
  readonly moves: Map<number, TextMove | null>;
}

function lazyBlockLeft(state: EditorState, from: number, listEnd: number, lazy: Map<string, number>): number {
  const key = `${from}:${listEnd}`;
  if (!lazy.has(key)) lazy.set(key, lazyBlockColumn(state, from, listEnd));
  return lazy.get(key)!;
}

/** 1 where a quote's mark, ending at `markTo`, is a `>` the line writes a
 *  space after: the quote's content starts past that space, as on the
 *  quote's other lines. */
function quoteSpaceKept(state: EditorState, markTo: number): number {
  return state.sliceDoc(markTo - 1, markTo) === ">" && /^[ \t]$/.test(state.sliceDoc(markTo, markTo + 1)) ? 1 : 0;
}

/** How many quote marks stand in front of `item`'s marker. */
function quotesBefore(state: EditorState, item: Item): number {
  return (state.sliceDoc(item.line.from, item.markFrom).match(/>/g) ?? []).length;
}

function outdentChange(state: EditorState, item: Item): MarkerChange | null {
  const parent = parentItem(item.node);
  // Out of the parent item to its own marker's column; at the top level, back
  // to where the line's container (a quote, or the margin) starts.
  const quote = lineStructure(state, item.line).quote;
  const target = parent ? markColumn(state, parent) - quoteSpace(state, markOf(parent as unknown as ItemNode)) + quoteSpace(state, item.markFrom) : quote ? columnAt(state, quote.markTo) + quoteSpaceKept(state, quote.markTo) : 0;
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
  const outdented: { node: NodeLike; textColumn: number; shift: number; restShift: number; laterShift: number }[] = [];
  const firstLine = state.doc.lineAt(range.from).number;
  const lastLine = state.doc.lineAt(range.to).number;
  const around: Around = { selectedTo: state.doc.line(lastLine).to, lazy: new Map(), moves: new Map() };
  const items = Array.from({ length: lastLine - firstLine + 1 }, (_, i) => itemOn(state, state.doc.line(firstLine + i)));
  if (dir === "outdent") outdentMoves(state, items, around);
  // An item moves with everything in it, so an item inside one that moves
  // is not moved again.
  let movedTo = -1;
  let firstMoved: ItemNode | null = null;
  const placed = new Map<number, number>();
  const fenced = new Set<number>();
  for (const item of items) {
    if (!item || item.markFrom < movedTo) continue;
    const change = dir === "indent" ? indentChange(state, item, placed) : outdentChange(state, item);
    if (!change) continue;
    const listEnd = item.node.parent?.to ?? item.node.to;
    if (dir === "indent" && !itemAfter(item.node as unknown as ItemNode) && joinsAfterList(state, listEnd, placed.get(item.node.from)!, quotesBefore(state, item))) continue;
    // An item it goes under that stays ends a fence its end closed.
    const under = dir === "indent" ? previousItem(item.node) : null;
    if (under && !placed.has(under.from) && !fenced.has(under.from)) changes.push(...fenceEndingItem(state, under));
    if (under) fenced.add(under.from);
    firstMoved ??= item.node as unknown as ItemNode;
    const markEnd = item.node.getChild("ListMark")?.to ?? item.markFrom;
    const moved = { ...item, textColumn: textColumn(item.line.text, markEnd - item.line.from) };
    const text = dir === "outdent" ? around.moves.get(item.markFrom)! : movedText(state, item, markEnd, change, false, around);
    // An item that cannot keep its reading stops the key: the others moving
    // without it would leave what stands between them reading differently.
    if (!text) return true;
    const { shift, markShift, quoteSpace, gap } = text;
    changes.push(change, ...(gap ? [gap] : []), ...shiftItemLines(state, moved, shift, markShift, dir === "indent", quoteSpace));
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
      if (rest === "blocked") return true;
      changes.push(...rest.changes);
      // The parent's later content goes under the last item moved out of it.
      const parent = parentItem(item.node);
      if (parent) lastOutOf.set(parent.from, { node: item.node, column: outdentedText, gained: rest.taken });
      outdented.push({ node: item.node, textColumn: outdentedText, shift, restShift: rest.shift, laterShift: 0 });
    }
  }
  for (const { node, column, gained } of lastOutOf.values()) {
    const entry = outdented.find((moved) => moved.node.from === node.from);
    const rest = parentRestKeptUnder(state, node, column, gained, state.doc.line(lastLine).to, entry?.restShift ?? 0, (markFrom) => around.moves.get(markFrom) != null);
    if (rest === "blocked") return true;
    changes.push(...rest.changes);
    if (entry) entry.laterShift = rest.shift;
  }
  const moves = state.changes(changes);
  const leftBehind = numbersLeftBehind(state, outdented);
  if (leftBehind === "blocked") return true;
  changes.push(...leftBehind.changes);
  movedOrdered.push(...itemsLeftAfter(state, indented));
  // Still consume Tab inside a list when nothing moves (first item, or top-level
  // outdent), so it never drops a literal tab into the list.
  if (changes.length === 0) return true;

  const userEvent = dir === "indent" ? "input.indent" : "delete.dedent";
  // Number the moved items in the document they were moved into, then the
  // items the move made out of text.
  // Tab writes the number again with the indent: a caret in it stays after it.
  const caret = caretThroughRewrite(state, changes);
  const shifted = state.update({ changes, selection: caret });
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
    return { number: numberAt(state, mark), previous: around(item && itemBefore(item)), next: around(item && itemAfter(item)), first: around(item && firstItemOf(item)) };
  };
  const was = new Map<number, Before>();
  [...new Set(movedOrdered)].forEach((pos, i) => was.set(outdentedMarkers[i], before(pos)));
  indentedFrom.forEach((mark, i) => was.set(indentedMarkers[i], before(mark)));
  const joinStarts = new Set(joiningOrdered.map((pos) => mapper.mapPos(pos, 1)));
  const toBefore = new ChangeMapper(set.invert(state.doc));
  const stepBefore = (item: ItemNode): 0 | 1 | null => {
    const then = itemMarkedAt(state, toBefore.mapPos(markOf(item), 1));
    const previous = then && itemBefore(then);
    const before = previous && numberAt(state, markOf(previous));
    const own = then && numberAt(state, markOf(then));
    return before == null || own == null ? null : own === before ? 0 : own === before + 1 ? 1 : null;
  };
  const numbers = markers.length > 0 ? numberAfterPrevious(moved, treeAt(moved, markers[markers.length - 1]), markers, was, stepBefore, joinStarts) : [];
  const numbered = moved.update({ changes: numbers, selection: caretThroughRewrite(moved, numbers) });
  const fresh = firstMoved ? newItemNumbers(state, set.compose(numbered.changes), numbered.state, firstMoved) : [];
  const freshened = numbered.state.update({ changes: fresh });
  const toFreshened = set.compose(numbered.changes).compose(freshened.changes);
  const joined = joiningOrdered.flatMap((pos) => numbersJoining(freshened.state, toFreshened.mapPos(pos, 1)));
  view.dispatch(
    { changes, selection: caret, scrollIntoView: true, userEvent },
    { changes: underText, sequential: true },
    { changes: numbers, selection: numbered.selection, sequential: true },
    { changes: fresh, sequential: true },
    { changes: joined, sequential: true },
  );
  return true;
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


/** A caret inside a number that `numbers` rewrites stays at the number's
 *  end; mapped through the change it would fall to the line's start. In
 *  an indent written again as spaces it keeps its columns from the
 *  indent's end, where the text it stands before begins. */
function caretThroughRewrite(state: EditorState, numbers: readonly ChangeSpec[]): EditorSelection | undefined {
  const caret = state.selection.main;
  if (!caret.empty || state.selection.ranges.length > 1) return undefined;
  const set = state.changes(numbers);
  for (const change of numbers as { from: number; to?: number; insert?: string }[]) {
    if (change.to === undefined || caret.head <= change.from || caret.head >= change.to || change.insert === undefined) continue;
    const end = set.mapPos(change.from, -1) + change.insert.length;
    const line = state.doc.lineAt(change.from);
    const indent = /^[ \t]*$/.test(state.sliceDoc(change.from, change.to) + change.insert);
    if (!indent || line.to < change.to) return EditorSelection.single(end);
    const before = countColumn(line.text, TAB, change.to - line.from) - countColumn(line.text, TAB, caret.head - line.from);
    return EditorSelection.single(Math.max(end - change.insert.length, end - before));
  }
  return undefined;
}

export const indentListItem: Command = (view) => changeListIndent(view, "indent");
export const outdentListItem: Command = (view) => changeListIndent(view, "outdent");
