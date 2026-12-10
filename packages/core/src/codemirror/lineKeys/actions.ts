/**
 * What each action of the line-key table does. An action edits the caret's
 * line and its neighbour, and returns whether it applied; `false` passes the
 * key to the next action the table names, then to the bindings below it.
 */

import { type ChangeSet, countColumn, EditorSelection, type ChangeSpec, type EditorState, type Line } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { fenceBackspaceGuard } from "../code/fenceDeleteGuards";
import { lineStructure, type LineStructure, paragraphContainerAbove } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { applyDeletion, deleteAfter, deleteBefore, tableBefore, tableDeleteStep } from "../interaction/visibleDelete";
import { TAB } from "../list/itemLines";
import { canCarry, delimiterOf, firstSubItem, type ItemNode, itemAfter, itemBefore, itemNumber, markColumn, markOf, numberBeforeList, numberBeforeRest, numbersAfterJoin, numbersAfterMerge, numbersLeftBehind, restStandsIn } from "../list/itemNumbers";
import { indentListItem, outdentListItem } from "../list/listIndent";
import { closingGapBreaksTable, tableStartingOn } from "../table/tableJoinGuard";
import { selectionBreaksTable } from "../table/selectionTableGuard";
import { editChangesTable } from "../table/tableExtent";
import type { Action } from "./table";

/** The caret and its line, as an action receives them. With a selection,
 *  `pos` is where it starts and `line` is the line it starts on. */
export interface Press {
  pos: number;
  /** Where the selection ends; `pos` for a caret. */
  to: number;
  line: Line;
  structure: LineStructure;
  /** The marker just typed at the start of the line's text, for a typed-marker key. */
  typed?: string;
}

type Run = (view: EditorView, press: Press) => boolean;

const LIST_MARK = /^(?:[-*+]|\d+[.)]) ?/;
const NUMBER = /^\d+/;

function edit(view: EditorView, changes: ChangeSpec, caret: number, userEvent: string): boolean {
  view.dispatch({ changes, selection: EditorSelection.cursor(caret), userEvent, scrollIntoView: true });
  return true;
}

/** Nothing goes that would change a table it does not take whole. */
const erase = (view: EditorView, change: { from: number; to: number; insert?: string }, caret: number): boolean =>
  editChangesTable(view.state, [change]) || edit(view, change, caret, "delete.backward");
const enter = (view: EditorView, changes: ChangeSpec, caret: number): boolean => edit(view, changes, caret, "input");

/** `pos` is prose inside a list item, not code. */
function inListItem(state: EditorState, pos: number): boolean {
  let inItem = false;
  for (let node: { name: string; parent: unknown } | null = treeAt(state, pos).resolveInner(pos, 1); node; node = node.parent as typeof node) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") return false;
    if (node.name === "ListItem") inItem = true;
  }
  return inItem;
}

const removeMarker: Run = (view, { line, structure }) => {
  const { list } = structure;
  if (list) return takeMarker(view, line, list.markFrom, list.markTo);
  const mark = structure.heading;
  return mark ? erase(view, { from: mark.markFrom, to: mark.markTo }, mark.markFrom) : false;
};

const markerToIndent: Run = (view, { line, structure }) => {
  const { list } = structure;
  if (!list) return false;
  const { state } = view;
  if (afterParentMarker(state, line, list.markFrom)) return takeMarker(view, line, list.markFrom, list.markTo);
  const mark = state.sliceDoc(list.markFrom, list.markTo);
  // A task's text lines up under its checkbox: the item's content starts
  // right after the bullet, and deeper indentation would read as code.
  const indent = " ".repeat(LIST_MARK.exec(mark)?.[0].length ?? mark.length);
  const toIndent = { from: list.markFrom, to: list.markTo, insert: indent };
  const textStart = list.markFrom + indent.length;
  // Whether the indented line still belongs to an item depends on more than
  // the line above (the item's own indentation, a gap), so ask the parser.
  if (!inListItem(state.update({ changes: toIndent }).state, textStart)) return false;
  if (editChangesTable(state, [toIndent])) return true;
  return edit(view, withNumbersBelow(state, toIndent, itemMarkedAt(state, list.markFrom)), textStart, "delete.backward");
};

/** `change` with the items below `item` numbered once its text has joined
 *  the item above. */
function withNumbersBelow(state: EditorState, change: ChangeSpec, item: ItemNode | null): ChangeSpec[] {
  return [change, ...(item ? numbersAfterJoin(state, item, markColumn(state, item)) : [])];
}

/** The marker goes and the text stays where it stands: after a parent's
 *  marker the parent's text, otherwise a paragraph. The items after it
 *  stand under that text and count from there. */
function takeMarker(view: EditorView, line: Line, markFrom: number, markTo: number): boolean {
  const { state } = view;
  const change = { from: markFrom, to: markTo };
  if (editChangesTable(state, [change])) return true;
  const item = itemMarkedAt(state, markFrom);
  const textColumn = countColumn(line.text, TAB, markFrom - line.from);
  const changes = state.changes([change, ...(item ? numbersAfterTaking(state, line, item, textColumn) : [])]);
  const sub = item && firstSubItem(item);
  return edit(view, sub ? withMergedSubList(state, changes, markOf(sub)) : changes, markFrom, "delete.backward");
}

/** The numbers of the items after `item` once its marker goes and its text
 *  starts at `textColumn`. After an item in its list, they stay in that
 *  list; after a parent's marker or at the list's start, they stand under
 *  its text. */
function numbersAfterTaking(state: EditorState, line: Line, item: ItemNode, textColumn: number): ChangeSpec[] {
  if (itemBefore(item) && !afterParentMarker(state, line, markOf(item))) return numbersAfterJoin(state, item, textColumn);
  return numbersLeftBehind(state, [{ node: item, textColumn }]);
}

/** `changes`, and if they join the sub-list whose first marker is at
 *  `marker` to the list before it, its items counting on from that list. */
function withMergedSubList(state: EditorState, changes: ChangeSet, marker: number): ChangeSet {
  const after = state.update({ changes }).state;
  const first = itemMarkedAt(after, changes.mapPos(marker, 1));
  return first ? changes.compose(after.changes(numbersAfterMerge(after, first))) : changes;
}

const removeIndent: Run = (view, { line, structure }) => erase(view, { from: line.from, to: structure.contentFrom }, line.from);

const closeGapAbove: Run = (view, { pos, line }) => {
  const { state } = view;
  const above = state.doc.line(line.number - 1);
  const table = tableStartingOn(state, line);
  if (table && above.number > 1 && closingGapBreaksTable(state, state.doc.line(above.number - 1), table)) return true;
  return erase(view, { from: above.from, to: line.from }, pos - (line.from - above.from));
};

const joinHeadingAbove: Run = (view, { line, structure }) => {
  if (!structure.heading) return false;
  const above = view.state.doc.line(line.number - 1);
  return erase(view, { from: above.to, to: structure.heading.markTo }, above.to);
};

/** Never edits the table's hidden source: the caret parks at the table's
 *  end, and from there the whole table goes. */
const parkAtTable: Run = (view, { pos, line }) => {
  const table = tableBefore(view, pos) ?? tableBefore(view, line.from);
  return table ? tableDeleteStep(view, table, pos, table.to) : false;
};

/** The line's own marker gives way to the one typed after it. */
const replaceMarker: Run = (view, { pos, structure, typed }) => {
  const own = structure.list ?? structure.heading;
  if (!own || !typed) return false;
  return edit(view, { from: own.markFrom, to: pos, insert: `${typed} ` }, own.markFrom + typed.length + 1, "input.type");
};

/**
 * The stock split leaves the empty item spelled `- [ ]`, without its space,
 * which the grammar reads as a bullet with the text `[ ]`. The line above
 * keeps an empty unchecked box; the text moves down with the marker and the
 * state it had (#95).
 */
const splitTask: Run = (view, { pos, line, structure }) => {
  const { list } = structure;
  if (!list) return false;
  const { state } = view;
  const mark = state.sliceDoc(list.markFrom, list.markTo);
  const insert = `${state.lineBreak}${containerPrefix(state, line.from, list.markFrom)}${mark}`;
  return enter(
    view,
    [
      { from: list.markFrom, to: list.markTo, insert: mark.replace(/\[[xX]\]/, "[ ]") },
      { from: pos, insert },
    ],
    pos + insert.length,
  );
};

/**
 * The empty item becomes an empty line, with one more above it when the
 * line above has text. Directly under that text, what is typed next would
 * be a further line of it (of the last item, of the paragraph), not the
 * paragraph the editor draws.
 */
const leaveList: Run = (view, { line, structure }) => {
  const { list } = structure;
  if (!list) return false;
  const { state } = view;
  // What stands in front of the marker: the quote the list is in.
  const prefix = state.sliceDoc(line.from, list.markFrom);
  const above = line.number > 1 ? state.doc.line(line.number - 1).text : "";
  const underText = above.startsWith(prefix) && above.slice(prefix.length).trim() !== "";
  const gap = underText ? `${prefix.trimEnd()}${state.lineBreak}` : "";
  // Past the emptied line the items stay in the list and count on.
  const item = itemMarkedAt(state, list.markFrom);
  const numbers = item && itemBefore(item) ? numbersAfterJoin(state, item, markColumn(state, item)) : [];
  const changes = state.changes([{ from: line.from, to: line.to, insert: `${gap}${prefix}` }, ...numbers]);
  return enter(view, changes, line.from + gap.length + prefix.length);
};

/** The marker of the item after one marked `mark`: the next number, an empty box. */
function nextMarker(mark: string): string {
  const next = mark.replace(NUMBER, (digits) => String(Number.parseInt(digits, 10) + 1)).replace(/\[[xX]\]/, "[ ]");
  return `${next.trimEnd()} `;
}

/** The item of `list` that `pos` is in, however deep inside it. */
function itemOf(state: EditorState, list: ItemNode, pos: number): ItemNode | null {
  for (let node = treeAt(state, pos).resolveInner(pos, -1) as ItemNode | null; node; node = node.parent) {
    if (node.name === "ListItem" && node.parent?.from === list.from && node.parent.to === list.to) return node;
  }
  return null;
}

/** The marker's delimiter: `.` or `)`. Lists with different ones never join. */

const sameNode = (a: ItemNode | null | undefined, b: ItemNode | null | undefined): boolean =>
  !!a && !!b && a.name === b.name && a.from === b.from && a.to === b.to;

/**
 * The number the items after `last`, in its ordered list, count on from
 * once an item is split at `from` and the text up to inside `last` goes:
 * the new item's number in the split item's list, or the number of the
 * item `from` stays in in a list around it, unless that list is in the
 * split item. Otherwise the rest stand where
 * `last`'s contents do, after the new item, whose text starts at
 * `textColumn`: inside it they count on as `numberBeforeRest` says, and
 * beside it they count on from it when they share its delimiter, or begin
 * a list of their own. `numberOf` reads an item's number as this edit has
 * given it so far, and `joinedTo` is the last number given to items of an
 * inner list that joined the split item's list after the new item.
 * Undefined when the list loses no items.
 */
function numberBefore(state: EditorState, split: ItemNode, last: ItemNode, at: SplitAt, numberOf: (item: ItemNode) => number | null, joinedTo: number | undefined): number | undefined {
  const list = last.parent!;
  const kept = itemOf(state, list, at.from);
  const splitNumber = split.parent?.name === "OrderedList" ? itemNumber(state, split) : null;
  if (sameNode(kept, split)) return splitNumber === null ? undefined : (joinedTo ?? splitNumber + 1);
  // A list inside the split item, past its marker: the rest go with the
  // new item and begin a list of their own there.
  if (kept && split.from < list.from && list.to <= split.to) return undefined;
  if (kept) return sameNode(kept, last) ? undefined : (itemNumber(state, kept) ?? undefined);
  if (restStandsIn(state, last, at.textColumn)) return numberBeforeRest(state, last, at.textColumn, numberOf, at.to) ?? undefined;
  const beside = itemBeside(state, split, last);
  if (beside) return sameNode(beside, split) ? splitNumber! + 1 : (numberOf(beside) ?? undefined);
  return numberBeforeList(state, list) ?? undefined;
}

/**
 * The ordered item that items standing where `rest` does, once they move
 * up past the split, stand beside and whose list they join: the split
 * item, or one it is in whose marker stands at or left of theirs. Null
 * when they stand inside that item's text, or the lists cannot join.
 */
function itemBeside(state: EditorState, split: ItemNode, rest: ItemNode): ItemNode | null {
  const column = markColumn(state, rest);
  let item: ItemNode | null = split;
  while (item && (item.name !== "ListItem" || markColumn(state, item) > column)) item = item.parent;
  if (!item || item.parent?.name !== "OrderedList" || delimiterOf(state, item) !== delimiterOf(state, rest)) return null;
  const mark = item.getChild("ListMark");
  const insideText = !sameNode(item, split) && mark !== null && column > markColumn(state, item) + (mark.to - mark.from);
  return insideText ? null : item;
}

/** Where an item is split: the selection it deletes, and the column the
 *  new item's text starts at. */
type SplitAt = { from: number; to: number; textColumn: number };

/** The items after `last` stand beside the new item once the split item is
 *  split at `at`, and join its list. */
function joinsSplitList(state: EditorState, split: ItemNode, last: ItemNode, at: SplitAt): boolean {
  if (itemOf(state, last.parent!, at.from) || restStandsIn(state, last, at.textColumn)) return false;
  return sameNode(itemBeside(state, split, last), split);
}

/**
 * The numbers of the ordered items below an item split at `from`, when the
 * split deletes up to `to`. In each ordered list around `to`, the items
 * after the one `to` is in count on from the item now before them, as far
 * as they counted up before, and while their width can change. The new
 * item's text starts at `textColumn`.
 */
function renumberBelow(state: EditorState, from: number, to: number, textColumn: number, markFrom: number): ChangeSpec[] {
  let split = treeAt(state, from).resolveInner(from, -1) as ItemNode | null;
  while (split && (split.name !== "ListItem" || markOf(split) !== markFrom)) split = split.parent;
  if (!split) return [];
  const changes: ChangeSpec[] = [];
  // Inner lists are numbered first, and an outer list can count on from one.
  const given = new Map<number, number>();
  const numberOf = (item: ItemNode) => given.get(markOf(item)) ?? itemNumber(state, item);
  /** Number `first` and the items after it as far as they counted up, on
   *  from `number`; the last number given. */
  const countOn = (first: ItemNode | null, number: number, counted: number): number | undefined => {
    let last: number | undefined;
    for (let next = first; next && itemNumber(state, next) === counted + 1; next = itemAfter(next)) {
      counted += 1;
      number += 1;
      if (!canCarry(state, next, number)) break;
      const mark = markOf(next);
      const digits = NUMBER.exec(state.sliceDoc(mark, next.to))?.[0] ?? "";
      given.set(mark, number);
      last = number;
      if (digits !== String(number)) changes.push({ from: mark, to: mark + digits.length, insert: String(number) });
    }
    return last;
  };
  const at = { from, to, textColumn };
  let joinedTo = numberJoiningSubList(state, split, at, countOn);
  for (let last = treeAt(state, to).resolveInner(to, -1) as ItemNode | null; last; last = last.parent) {
    if (last.name !== "ListItem" || last.parent?.name !== "OrderedList") continue;
    const number = numberBefore(state, split, last, at, numberOf, joinedTo);
    const counted = itemNumber(state, last);
    if (number === undefined || counted === null) continue;
    const lastGiven = countOn(itemAfter(last), number, counted);
    if (lastGiven !== undefined && joinsSplitList(state, split, last, at)) joinedTo = lastGiven;
  }
  return changes;
}

/**
 * The sub-list of the item the selection ends in follows the new item.
 * Standing left of the new item's text, it joins the list of the item it
 * stands beside, `itemBeside`, and counts on: from the new item in the
 * split item's list, or from the outer item. The last number given, when
 * it joins the split item's list.
 */
function numberJoiningSubList(state: EditorState, split: ItemNode, at: SplitAt, countOn: (first: ItemNode | null, number: number, counted: number) => number | undefined): number | undefined {
  const first = subListAfter(state, at.to);
  const firstNumber = first && itemNumber(state, first);
  if (!first || firstNumber === null || markColumn(state, first) >= at.textColumn) return undefined;
  const beside = itemBeside(state, split, first);
  const besideNumber = beside && itemNumber(state, beside);
  // Further than three columns past the item it would stand beside, it is
  // no longer a list: text under that item's text, or code.
  if (!beside || besideNumber === null || markColumn(state, first) - markColumn(state, beside) > 3) return undefined;
  const joinsSplit = sameNode(beside, split);
  const last = countOn(first, joinsSplit ? besideNumber + 1 : besideNumber, firstNumber - 1);
  return joinsSplit ? last : undefined;
}

/** The first item of the ordered sub-list that follows the line `pos` is
 *  on, past empty lines alone, in the item `pos` is in. In a quote, the
 *  lines keep their quote marks. */
function subListAfter(state: EditorState, pos: number): ItemNode | null {
  let item = treeAt(state, pos).resolveInner(pos, -1) as ItemNode | null;
  while (item && item.name !== "ListItem") item = item.parent;
  const lineEnd = state.doc.lineAt(pos).to;
  for (let part = item?.firstChild ?? null; part; part = part.nextSibling) {
    if (part.from < lineEnd || part.name === "QuoteMark") continue;
    const follows = part.name === "OrderedList" && /^[\s>]*$/.test(state.sliceDoc(lineEnd, part.from));
    return follows ? part.getChild("ListItem") : null;
  }
  return null;
}

/**
 * Split the line: what stands before `from` stays, `carried` starts the new
 * line, and the selection goes. Text split in front of a space starts the
 * new line without it.
 */
function split(view: EditorView, { to }: Press, from: number, upper: string, carried: string, more: ChangeSpec[] = []): boolean {
  const { state } = view;
  const rest = state.doc.lineAt(to);
  const inText = state.sliceDoc(rest.from, to).trim() !== "";
  const spaces = inText ? (/^[ \t]+(?=\S)/.exec(state.sliceDoc(to, rest.to))?.[0].length ?? 0) : 0;
  const insert = upper + state.lineBreak + carried;
  return enter(view, [{ from, to: to + spaces, insert }, ...more], from + insert.length);
}

/** Where the text before `pos` on its line ends, apart from spaces. */
function textEnd(state: EditorState, line: Line, pos: number): number {
  return line.from + state.sliceDoc(line.from, pos).trimEnd().length;
}

/** `to`, or past the list marker it stands at or in on a later line than
 *  `line`: the new item has its own marker, and the joined one's goes. */
function pastMarkerAt(state: EditorState, line: Line, to: number): number {
  const at = state.doc.lineAt(to);
  if (at.number === line.number) return to;
  const marker = lineStructure(state, at).list;
  return marker && to <= marker.markTo ? marker.markTo : to;
}

/** The line's text from `from` to `to`, with the markers of the items
 *  around the line's own written as spaces: the new line stands in those
 *  items, not as another of them. */
function containerPrefix(state: EditorState, from: number, to: number): string {
  let prefix = state.sliceDoc(from, to);
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== "ListMark" && node.name !== "TaskMarker") return;
      if (node.from < from || node.to > to) return;
      const at = node.from - from;
      prefix = prefix.slice(0, at) + " ".repeat(node.to - node.from) + prefix.slice(at + node.to - node.from);
    },
  });
  return prefix;
}

/** The next item directly below, never with a gap. An ordered item takes
 *  the next number, and the items after it count on. */
const splitItem: Run = (view, press) => {
  const { line, structure } = press;
  const { list } = structure;
  if (!list) return false;
  const { state } = view;
  const pos = Math.max(press.pos, list.markTo);
  const carried = containerPrefix(state, line.from, list.markFrom) + nextMarker(state.sliceDoc(list.markFrom, list.markTo));
  // A task's box needs its space to stay a box.
  const from = list.task ? pos : textEnd(state, line, pos);
  const to = pastMarkerAt(state, line, Math.max(press.to, pos));
  return split(view, { ...press, to }, from, "", carried, renumberBelow(state, pos, to, countColumn(carried, TAB, carried.length), list.markFrom));
};

/** A line of a quote written without its mark gets one when it is split,
 *  so both halves stay in the quote. */
const continueQuote: Run = (view, press) => {
  const { pos, line, structure } = press;
  const { state } = view;
  const own = structure.quote ? state.sliceDoc(line.from, structure.contentFrom) : "";
  const from = textEnd(state, line, pos);
  return split(view, press, from, from === line.from ? ">" : "", own || "> ");
};

/** The new line starts as this one does, up to the caret: its indent, and
 *  the quote a heading stands in. A line split inside its indent leaves an
 *  empty line above, not one of spaces. */
const newline: Run = (view, press) => {
  const { pos, line, structure } = press;
  const start = Math.min(pos, structure.contentFrom);
  return split(view, press, start === pos ? line.from : pos, "", view.state.sliceDoc(line.from, start));
};

/** An empty item written after its parent's marker, as in `- - `, leaves
 *  its list: its marker goes and the parent's stays. The parent, now
 *  empty, stands after an empty line when it would read as more of the
 *  paragraph above. */
const leaveInnerList: Run = (view, { line, structure }) => {
  const { list } = structure;
  if (!list) return false;
  const { state } = view;
  if (!afterParentMarker(state, line, list.markFrom)) return false;
  const outer = itemMarkedAt(state, list.markFrom)?.parent?.parent ?? null;
  const parent = outer?.name === "ListItem" ? outer : null;
  const gap = continuesParagraph(state, line, parent) ? gapLine(state, containerPrefix(state, line.from, list.markFrom)) : "";
  const item = itemMarkedAt(state, list.markFrom);
  const textColumn = countColumn(line.text, TAB, list.markFrom - line.from);
  const numbers = item ? numbersLeftBehind(state, [{ node: item, textColumn }]) : [];
  const changes = state.changes([{ from: line.from, insert: gap }, { from: list.markFrom, to: line.to }, ...numbers]);
  return enter(view, changes, changes.mapPos(list.markFrom, -1));
};

/** A list marker stands before `markFrom` on `line`, as in `- - a`. */
function afterParentMarker(state: EditorState, line: Line, markFrom: number): boolean {
  return containerPrefix(state, line.from, markFrom) !== state.sliceDoc(line.from, markFrom);
}

/** Left empty, `item` would read as more of the paragraph that ends on the
 *  line above: an empty item cannot interrupt a paragraph in its own
 *  container, and only the first item of a list stands right after one. */
function continuesParagraph(state: EditorState, line: Line, item: ItemNode | null): boolean {
  const container = item?.parent?.parent;
  const above = paragraphContainerAbove(state, line);
  if (!item || itemBefore(item) || !container || !above) return false;
  return above.name === container.name && above.from === container.from;
}

/** Insert `above` and a line break in front of the caret's line. */
function openAbove(view: EditorView, { pos, line }: Press, above: string): boolean {
  const insert = above + view.state.lineBreak;
  return enter(view, { from: line.from, insert }, pos + insert.length);
}

/** The new empty item takes the line's start, outer markers included, and
 *  the item moves down inside them. Where it would read as more of the
 *  paragraph above, it stands after an empty line in the line's quote.
 *  The item moved down, and those counting up after it, count on. */
const openItemAbove: Run = (view, press) => {
  const { list } = press.structure;
  if (!list) return false;
  const { state } = view;
  const { line } = press;
  const item = itemMarkedAt(state, list.markFrom);
  const marker = state.sliceDoc(line.from, list.markTo).trimEnd();
  const inside = containerPrefix(state, line.from, list.markFrom);
  const insert = continuesParagraph(state, line, item) ? gapLine(state, inside) : "";
  const changes = state.changes([
    { from: line.from, to: list.markFrom, insert: insert + marker + state.lineBreak + inside },
    ...(item ? numbersCountingOn(state, item) : []),
  ]);
  return edit(view, changes, changes.mapPos(press.pos, 1), "input");
};

/** An empty line in the quotes `inside` holds. */
function gapLine(state: EditorState, inside: string): string {
  return inside.trimEnd() + state.lineBreak;
}

/** The list item whose marker starts at `markFrom`. */
function itemMarkedAt(state: EditorState, markFrom: number): ItemNode | null {
  let item = treeAt(state, markFrom).resolveInner(markFrom, 1) as ItemNode | null;
  while (item && item.name !== "ListItem") item = item.parent;
  return item && markOf(item) === markFrom ? item : null;
}

/** `first` and the ordered items counting up after it, each one higher.
 *  A list that repeats one number keeps it. */
function numbersCountingOn(state: EditorState, first: ItemNode): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  let counted = itemNumber(state, first);
  const beside = [itemBefore(first), itemAfter(first)];
  if (beside.some((item) => item && itemNumber(state, item) === counted)) return changes;
  for (let item: ItemNode | null = first; item && counted !== null && itemNumber(state, item) === counted; item = itemAfter(item)) {
    if (!canCarry(state, item, counted + 1)) break;
    const mark = markOf(item);
    const digits = NUMBER.exec(state.sliceDoc(mark, item.to))?.[0] ?? "";
    changes.push({ from: mark, to: mark + digits.length, insert: String(counted + 1) });
    counted += 1;
  }
  return changes;
}

/** Splitting at a heading's start would keep the hashes on the empty line
 *  and turn the heading's text into body text. */
const moveHeadingDown: Run = (view, { pos, line, structure }) => {
  const { heading } = structure;
  if (!heading) return false;
  // What stands in front of the hashes (a quote's `> `) starts both lines.
  const insert = view.state.lineBreak + view.state.sliceDoc(line.from, heading.markFrom);
  return enter(view, { from: heading.markFrom, insert }, pos + insert.length);
};

export const ACTIONS: Record<Action, Run> = {
  deleteBefore: (view, { pos }) => deleteBefore(view, pos),
  removeMarker,
  markerToIndent,
  removeIndent,
  closeGapAbove,
  joinHeadingAbove,
  parkAtTable,
  parkAtFence: (view, { pos }) => fenceBackspaceGuard(view, pos),
  deleteSelection: (view, { pos, to }) => selectionBreaksTable(view.state, pos, to) || applyDeletion(view, pos, to),
  deleteAfter: (view, { pos }) => deleteAfter(view, pos),
  replaceMarker,
  splitItem,
  splitTask,
  leaveList,
  continueQuote,
  newline,
  openItemAbove,
  openLineAbove: (view, press) => openAbove(view, press, ""),
  leaveInnerList,
  moveHeadingDown,
  indentItem: (view) => indentListItem(view),
  outdentItem: (view) => outdentListItem(view),
  nothing: () => true,
  typeText: () => false,
  blockRule: () => false,
};
