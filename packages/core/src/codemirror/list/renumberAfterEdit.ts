/**
 * Numbering after a key takes an item's marker or empties the item. Where
 * the items after it stand once the marker goes (in the same list, under
 * the text it joins, in a list above, or now text) depends on how the
 * edited document parses, so the edit is applied first and those items
 * are numbered as that document reads them.
 */
import { type ChangeSet, type ChangeSpec, type EditorState, type Line, MapMode } from "@codemirror/state";
import { ChangeMapper } from "../core/changeMapper";
import { paragraphAbove } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { canCarry, columns, type ItemNode, itemBefore, itemNumber, markOf, nextTextColumn, padFor } from "./itemNumbers";

const MARKER = /^(\d+)[.)]/;

/** An item from before the edit, after the edited one: where its
 *  marker's delimiter was (past any digits, which the edit may rewrite),
 *  whether it is ordered, whether it started its list, and whether its
 *  list repeated one number. */
type Former = { delimiter: number; ordered: boolean; first: boolean; repeat: boolean };

/**
 * Which items the walk numbers: every ordered item after the edited one,
 * or only items the edit made out of text and the items counting on after
 * them, for a move whose own numbering covers the rest.
 */
type Scope = "all" | "new";

/**
 * `changes`, which take `item`'s marker or empty it, with the ordered items
 * after it numbered as the edited document reads them, through its
 * outermost list and the ordered lists right after that. An item after
 * another counts on from it, or repeats its number where both lists
 * repeated one. The first item of a list keeps its number, except right
 * under paragraph text, where only 1 starts a list. A former item that now
 * reads as text takes 1 when that makes it an item again. A number keeps
 * its width unless spaces after the marker keep the text where it stands;
 * otherwise it stays, and the items after it count on from it. Null when
 * the edit would turn a former item into code.
 */
export function renumberAfterEdit(state: EditorState, changes: ChangeSet, item: ItemNode): ChangeSet | null {
  return walkAfter(state, changes, state.update({ changes }).state, item, "all")?.result() ?? null;
}

/**
 * The numbers, as changes to `moved`, the document `changes` make, of the
 * ordered items a move of `item` made out of text, and of the items
 * counting on after them in their lists; the move numbers the rest itself.
 */
export function newItemNumbers(state: EditorState, changes: ChangeSet, moved: EditorState, item: ItemNode): ChangeSpec[] {
  return walkAfter(state, changes, moved, item, "new")!.numbers();
}

/** The walk over the items after `item` once `changes` apply; null when it
 *  finds a former item turned into code. */
function walkAfter(state: EditorState, changes: ChangeSet, edited: EditorState, item: ItemNode, scope: Scope): Walk | null {
  const { items, end } = itemsAround(item);
  const repeats = repeatingLists(state, items);
  const walk = new Walk(edited, changes);
  const forward = new ChangeMapper(changes);
  const formers: Former[] = [];
  for (const node of items) {
    const ordered = node.parent!.name === "OrderedList";
    const repeat = repeats.has(node.parent!.from);
    // A moved item stays one; a taken marker leaves none.
    const after = markOf(node) > markOf(item) || (scope === "new" && node.from === item.from);
    if (markOf(node) < markOf(item)) walk.repeats.set(forward.mapPos(markOf(node), -1), repeat);
    else if (after) formers.push({ delimiter: delimiterAt(state, markOf(node)), ordered, first: !itemBefore(node), repeat });
  }
  const from = forward.mapPos(markOf(item), 1);
  const lastLine = walk.edited.doc.lineAt(forward.mapPos(end, -1)).number;
  let next = 0;
  for (let n = walk.edited.doc.lineAt(from).number; n <= lastLine; n++) {
    const line = walk.edited.doc.line(n);
    const on: Map<number, Former | null> = new Map();
    for (; next < formers.length; next++) {
      const pos = walk.mapped(formers[next].delimiter);
      if (pos !== null && pos > line.to) break;
      if (pos !== null) on.set(pos, formers[next]);
    }
    for (const pos of orderedMarkersOn(walk.edited, line)) if (pos >= from && !on.has(pos)) on.set(pos, null);
    for (const pos of [...on.keys()].sort((a, b) => a - b)) {
      const former = on.get(pos)!;
      if (scope === "all" && former && becameCode(walk.edited, pos)) return null;
      if (!former || former.ordered) walk.number(pos, former, scope);
    }
  }
  return walk;
}

/**
 * The numbering of one edit, against one parse of the edited document.
 * Numbers that keep the structure collect as changes to that document;
 * only a marker that turns text back into an item, which the parse must
 * see, applies what has collected and parses again.
 */
class Walk {
  /** The edited document, parsed, without the numbers collected since. */
  edited: EditorState;
  /** From the original document to `edited`. */
  private applied: ChangeSet;
  private appliedMapper: ChangeMapper;
  /** Number changes to `edited`, and the numbers they give, by marker. */
  private pending: ChangeSpec[] = [];
  private given = new Map<number, number>();
  /** Whether each item numbered so far repeats the one before it. */
  repeats = new Map<number, boolean>();
  /** The items this walk gave a number, or found new. */
  private touched = new Set<number>();
  /** Where the original changes stand in `edited`, from and to. */
  private edits: number[] = [];

  constructor(edited: EditorState, changes: ChangeSet) {
    this.edited = edited;
    this.applied = changes;
    this.appliedMapper = new ChangeMapper(changes);
    changes.iterChangedRanges((_fromA, _toA, fromB, toB) => void this.edits.push(fromB, toB));
  }

  /** Where the marker whose delimiter is at the original `delimiter` is in
   *  `edited`; null if deleted. */
  mapped(delimiter: number): number | null {
    const at = this.appliedMapper.mapPos(delimiter, 1, MapMode.TrackDel);
    return at === null ? null : at - /\d*$/.exec(this.edited.sliceDoc(Math.max(0, at - 10), at))![0].length;
  }

  /** Number the marker at `pos`: a former item's, or, without `former`, an
   *  item the edit made. */
  number(pos: number, former: Former | null, scope: Scope): void {
    const node = orderedItemMarkedAt(this.edited, pos);
    if (!node) {
      if (former && scope === "all") this.restore(pos);
      return;
    }
    const previous = itemBefore(node);
    if (scope === "new" && former && !(previous && this.touched.has(markOf(previous)))) return;
    this.touched.add(pos);
    const repeated = (former?.repeat ?? false) && (!previous || this.repeats.get(markOf(previous)) === true);
    this.repeats.set(pos, repeated);
    const current = itemNumber(this.edited, node);
    const target = this.numberFor(node, previous, repeated, former?.first ?? false);
    if (current === null || target === null || target === current) return;
    const change = renumbering(this.edited, pos, String(current).length, target, canCarry(this.edited, node, target));
    if (!change) return;
    this.pending.push(...change);
    this.given.set(pos, target);
  }

  /** The number `node` reads as in the edited document. Only 1 starts a
   *  list right under paragraph text; a list that started there before the
   *  edit, under a paragraph the edit left alone, is as it was. */
  private numberFor(node: ItemNode, previous: ItemNode | null, repeated: boolean, wasFirst: boolean): number | null {
    if (previous) {
      const number = this.given.get(markOf(previous)) ?? itemNumber(this.edited, previous);
      return number === null || repeated ? number : number + 1;
    }
    const line = this.edited.doc.lineAt(markOf(node));
    const paragraph = paragraphAbove(this.edited, line);
    const underIt = paragraph?.parent && paragraph.parent.from === node.parent!.parent?.from;
    const startsAtOne = underIt && (!wasFirst || this.editReaches(paragraph.from, line.from));
    return startsAtOne ? 1 : itemNumber(this.edited, node);
  }

  /** Whether the original changes reach into `from`..`to` of `edited`. */
  private editReaches(from: number, to: number): boolean {
    for (let i = 0; i < this.edits.length; i += 2) if (this.edits[i] <= to && this.edits[i + 1] >= from) return true;
    return false;
  }

  /** Number 1 the marker at `pos`, which reads as text, when that makes it
   *  an item, and parse again with it. */
  private restore(pos: number): void {
    const change = restored(this.edited, pos);
    if (!change) return;
    const flush = this.edited.changes([...this.pending, ...change]);
    this.edited = this.edited.update({ changes: flush }).state;
    this.applied = this.applied.compose(flush);
    this.appliedMapper = new ChangeMapper(this.applied);
    const moved = new ChangeMapper(flush);
    this.edits = this.edits.map((at, i) => moved.mapPos(at, i % 2 === 0 ? -1 : 1));
    this.repeats = new Map([...this.repeats].map(([at, repeat]) => [moved.mapPos(at, -1), repeat]));
    this.touched = new Set([...this.touched].map((at) => moved.mapPos(at, -1)));
    this.touched.add(moved.mapPos(pos, 1));
    this.pending = [];
    this.given.clear();
  }

  /** The original changes with every number given. */
  result(): ChangeSet {
    return this.applied.compose(this.edited.changes(this.pending));
  }

  /** The numbers given, as changes to the edited document; for a walk that
   *  restores no item, that is the document the original changes make. */
  numbers(): ChangeSpec[] {
    return this.pending;
  }
}

/** The items of `item`'s outermost list and the ordered lists right after
 *  it, in document order, and where the last of those lists ends. */
function itemsAround(item: ItemNode): { items: ItemNode[]; end: number } {
  let outer: ItemNode = item.parent!;
  for (let node = outer.parent; node && (node.name === "ListItem" || node.name.endsWith("List")); node = node.parent) outer = node;
  const lists = [outer];
  for (let next = outer.nextSibling; next && (next.name === "OrderedList" || next.name === "QuoteMark"); next = next.nextSibling) {
    if (next.name === "OrderedList") lists.push(next);
  }
  const items: ItemNode[] = [];
  for (const list of lists) collectItems(list, items);
  return { items, end: lists[lists.length - 1].to };
}

/** Where the delimiter of the marker at `mark` stands, past its digits. */
function delimiterAt(state: EditorState, mark: number): number {
  return mark + (/^\d*/.exec(state.sliceDoc(mark, mark + 10))![0].length);
}

/** The markers of the ordered items that start on `line`, in order. */
function orderedMarkersOn(state: EditorState, line: Line): number[] {
  const marks: number[] = [];
  treeAt(state, line.to).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      if (node.name === "ListMark" && node.from >= line.from && node.node.parent?.parent?.name === "OrderedList") marks.push(node.from);
    },
  });
  return marks;
}

/** The marker at `pos` now stands in code. */
function becameCode(state: EditorState, pos: number): boolean {
  for (let node: ItemNode | null = treeAt(state, pos).resolveInner(pos, 1) as ItemNode; node; node = node.parent) {
    if (node.name === "CodeBlock" || node.name === "FencedCode") return true;
  }
  return false;
}

/** Push the items in `node`, in document order, those in its quotes too. */
function collectItems(node: ItemNode, items: ItemNode[]): void {
  if (node.name === "ListItem") items.push(node);
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === "ListItem" || child.name.endsWith("List") || child.name === "Blockquote") collectItems(child, items);
  }
}

/** The ordered lists, by start, among `items`' that number every item the
 *  same. */
function repeatingLists(state: EditorState, items: readonly ItemNode[]): Set<number> {
  const numbers = new Map<number, Set<number | null>>();
  const counts = new Map<number, number>();
  for (const node of items) {
    if (node.parent!.name !== "OrderedList") continue;
    const list = node.parent!.from;
    if (!numbers.has(list)) numbers.set(list, new Set());
    numbers.get(list)!.add(itemNumber(state, node));
    counts.set(list, (counts.get(list) ?? 0) + 1);
  }
  const repeating = new Set<number>();
  for (const [list, set] of numbers) if (set.size === 1 && counts.get(list)! > 1) repeating.add(list);
  return repeating;
}

/** The changes that write `number` over the marker's `digits` at `pos`:
 *  with its width where it `fits`, or narrower with spaces after the marker
 *  that keep its text where it stands. Null where neither can. */
function renumbering(state: EditorState, pos: number, digits: number, number: number, fits: boolean): ChangeSpec[] | null {
  const pad = fits ? 0 : padFor(state, pos, number);
  if (pad === null) return null;
  const spaces = pad > 0 ? [{ from: pos + digits + 1, insert: " ".repeat(pad) }] : [];
  return [{ from: pos, to: pos + digits, insert: String(number) }, ...spaces];
}

/** The change that numbers the marker at `pos`, which reads as text, 1,
 *  when that makes it an item, keeping its text where it stands where
 *  spaces after the marker can; null otherwise. */
function restored(state: EditorState, pos: number): ChangeSpec[] | null {
  const line = state.doc.lineAt(pos);
  const digits = MARKER.exec(state.sliceDoc(pos, line.to))?.[1];
  if (!digits || digits === "1") return null;
  const marker = /^[.)][ \t]*/.exec(state.sliceDoc(pos + digits.length, line.to))![0];
  const next = nextTextColumn(state, line.number);
  const fits = digits.length === 1 || next === null || next < columns(state.sliceDoc(line.from, pos) + "1" + marker);
  const change = renumbering(state, pos, digits.length, 1, fits);
  return change && orderedItemMarkedAt(state.update({ changes: change }).state, pos) ? change : null;
}

/** The ordered item whose marker starts at `pos`. */
function orderedItemMarkedAt(state: EditorState, pos: number): ItemNode | null {
  let node = treeAt(state, pos).resolveInner(pos, 1) as ItemNode | null;
  while (node && node.name !== "ListItem") node = node.parent;
  return node && node.parent?.name === "OrderedList" && markOf(node) === pos ? node : null;
}
