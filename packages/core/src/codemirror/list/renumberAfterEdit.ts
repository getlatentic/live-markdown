/**
 * Numbering after a key takes an item's marker or empties the item. Where
 * the items after it stand once the marker goes (in the same list, under
 * the text it joins, in a list above, or now text) depends on how the
 * edited document parses, so the edit is applied first and those items
 * are numbered as that document reads them.
 */
import { type ChangeSet, type ChangeSpec, type EditorState, MapMode } from "@codemirror/state";
import { ChangeMapper } from "../core/changeMapper";
import { PARAGRAPHS } from "../core/lineStructure";
import { canCarry, columns, type ItemNode, itemBefore, itemMarkedAt, itemNumber, markOf, nextTextColumn, padFor, writtenNumber } from "./itemNumbers";
import { inCode, type ItemScan, scanItems } from "./itemScan";

const MARKER = /^(\d+)[.)]/;

/** An item from before the edit, after the edited one: where its
 *  marker's delimiter stands once the edit applies (past any digits, which
 *  the walk may rewrite), whether it is ordered, whether it started its
 *  list, whether its list repeated one number, and where the delimiter of
 *  the item before it stands, null where the edit took that marker. */
type Former = { delimiter: number; ordered: boolean; first: boolean; repeat: boolean; previous: number | null };

/**
 * Which items the walk numbers: every ordered item after the edited one,
 * or only items the edit made out of text and the items counting on after
 * them, for a move whose own numbering covers the rest.
 */
type Scope = "all" | "new";

/**
 * `changes`, which take `item`'s marker or empty it, with the ordered items
 * after it numbered as the edited document reads them, through its
 * outermost list and the lists right after that. An item after
 * another counts on from it, or repeats its number where both lists
 * repeated one. The first item of a list keeps its number, except where
 * the edit puts it right under paragraph text, where only 1 starts a list.
 * A former item that reads as text once the edit applies takes 1 where
 * that makes it an item. A number keeps its width unless spaces after the
 * marker keep the text where it stands; otherwise it stays, and the items
 * after it count on from it. Null when the edit would turn a former item
 * into code.
 */
export function renumberAfterEdit(state: EditorState, changes: ChangeSet, item: ItemNode): ChangeSet | null {
  return walkAfter(state, changes, state.update({ changes }).state, item, "all")?.result(changes) ?? null;
}

/** `change`, which takes or empties the item marked at `markFrom`, with the
 *  ordered items after it numbered as the edited document reads them; null
 *  where it would turn one of them into code. */
export function numberedTaking(state: EditorState, change: ChangeSpec, markFrom: number): ChangeSet | null {
  const changes = state.changes(change);
  const item = itemMarkedAt(state, markFrom);
  return item ? renumberAfterEdit(state, changes, item) : changes;
}

/**
 * The numbers, as changes to `moved`, the document `changes` make, of the
 * ordered items a move of `item` made out of text, and of the items
 * counting on after them in their lists; the move numbers the rest itself.
 */
export function newItemNumbers(state: EditorState, changes: ChangeSet, moved: EditorState, item: ItemNode): ChangeSpec[] {
  return walkAfter(state, changes, moved, item, "new")!.numbers();
}

/**
 * The finished walk over the items after `item` once `changes` apply, or
 * null when a former item would stand in code.
 *
 * Restoring former items needs the parse to see them: the first walk finds
 * the formers that read as text, the next one walks with all of them
 * written 1, and a third without the restores that were not needed: those
 * still text, and those an earlier restore made items whatever their
 * number. Each walk reads the tree once, so a key costs time in proportion
 * to the list.
 */
function walkAfter(state: EditorState, changes: ChangeSet, edited: EditorState, item: ItemNode, scope: Scope): Walk | null {
  const { items, end } = itemsAround(item);
  const repeats = repeatingLists(state, items);
  const forward = new ChangeMapper(changes);
  const itemMark = markOf(item);
  const before = new Map<number, boolean>();
  const formers: Former[] = [];
  for (const node of items) {
    const mark = markOf(node);
    const repeat = repeats.has(node.parent!.from);
    if (mark < itemMark) before.set(forward.mapPos(mark, -1), repeat);
    // A moved item stays one; a taken marker leaves none.
    if (mark < itemMark || (mark === itemMark && !(scope === "new" && node.from === item.from))) continue;
    const delimiter = forward.mapPos(delimiterAt(state, mark), 1, MapMode.TrackDel);
    const above = itemBefore(node);
    const previous = above && forward.mapPos(delimiterAt(state, markOf(above)), 1, MapMode.TrackDel);
    if (delimiter !== null) formers.push({ delimiter, ordered: node.parent!.name === "OrderedList", first: !above, repeat, previous });
  }
  const span = { from: forward.mapPos(itemMark, 1), to: edited.doc.lineAt(forward.mapPos(end, -1)).to };
  const edits: number[] = [];
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => void edits.push(fromB, toB));
  let restores = new Map<number, ChangeSpec[]>();
  for (let round = 0; ; round++) {
    const walk = new Walk(edited, restores, before, edits, scope);
    walk.run(formers, span);
    const restoring = round === 0 && walk.toRestore.size > 0;
    const dropping = round > 0 && walk.unneeded.size > 0;
    // A former can stand in code only until an item above it is restored.
    if (!restoring && !dropping) return walk.formerInCode ? null : walk;
    restores = restoring ? walk.toRestore : new Map([...restores].filter(([at]) => !walk.unneeded.has(at)));
  }
}

/**
 * One walk over the items after the edit, against one parse of the edited
 * document with the restored markers written 1. The numbers it gives
 * collect as changes to that document.
 */
class Walk {
  /** The edited document with the restored markers, parsed. */
  readonly edited: EditorState;
  /** The restored markers, as changes to the edited document. */
  private readonly restoreSet: ChangeSet | null;
  private readonly toEdited: ChangeMapper | null;
  /** Number changes to `edited`, and the numbers they give, by marker. */
  private readonly pending: ChangeSpec[] = [];
  private readonly given = new Map<number, number>();
  /** Whether each item numbered so far repeats the one before it. */
  private readonly repeats: Map<number, boolean>;
  /** The items this walk gave a number, or found new. */
  private readonly touched = new Set<number>();
  /** Formers, by delimiter, that read as text: the restores to try; and
   *  the restores that did not make an item, or were not needed for one. */
  readonly toRestore = new Map<number, ChangeSpec[]>();
  readonly unneeded = new Set<number>();
  private scan: ItemScan = { items: new Map(), code: [] };
  /** The formers walked so far, by marker. */
  private readonly formerAt = new Map<number, Former>();
  /** Whether a former stands in code. */
  formerInCode = false;
  /** Where the text GitHub reads as one paragraph above each item, by
   *  marker, starts; null where none does. */
  private readonly textStarts = new Map<number, number | null>();

  constructor(
    base: EditorState,
    private readonly restores: ReadonlyMap<number, ChangeSpec[]>,
    before: ReadonlyMap<number, boolean>,
    /** Where the original changes stand in the edited document, from and
     *  to. The restores all come after them. */
    private readonly edits: readonly number[],
    private readonly scope: Scope,
  ) {
    this.repeats = new Map(before);
    if (restores.size === 0) {
      this.edited = base;
      this.restoreSet = this.toEdited = null;
      return;
    }
    this.restoreSet = base.changes([...restores.values()].flat());
    this.edited = base.update({ changes: this.restoreSet }).state;
    this.toEdited = new ChangeMapper(this.restoreSet);
  }

  /** Number the items in `span`, which the restores leave where it starts. */
  run(formers: readonly Former[], span: { from: number; to: number }): void {
    const to = this.toEdited ? this.toEdited.mapPos(span.to, 1) : span.to;
    this.scan = scanItems(this.edited, span.from, to);
    const marks = [...this.scan.items.keys()];
    let next = 0;
    for (const former of formers) {
      const pos = this.markerOf(former.delimiter);
      for (; next < marks.length && marks[next] < pos; next++) this.number(marks[next], null);
      if (marks[next] === pos) next++;
      if (this.scope === "all" && inCode(this.scan, pos)) this.formerInCode = true;
      this.formerAt.set(pos, former);
      if (former.ordered) this.number(pos, former);
    }
    for (; next < marks.length; next++) this.number(marks[next], null);
  }

  /** Where the marker whose delimiter is at `delimiter` before the restores
   *  starts in `edited`. */
  private markerOf(delimiter: number): number {
    const at = this.toEdited ? this.toEdited.mapPos(delimiter, 1) : delimiter;
    return at - /\d*$/.exec(this.edited.sliceDoc(Math.max(0, at - 10), at))![0].length;
  }

  /** Number the marker at `pos`: a former item's, or, without `former`, an
   *  item the edit made. */
  private number(pos: number, former: Former | null): void {
    const node = this.scan.items.get(pos);
    if (!node) {
      if (former && this.scope === "all") this.readsAsText(pos, former);
      return;
    }
    const previous = itemBefore(node);
    if (this.scope === "new" && former && !(previous && this.touched.has(markOf(previous)))) return;
    this.touched.add(pos);
    const repeated = (former?.repeat ?? false) && (!previous || this.repeats.get(markOf(previous)) === true);
    this.repeats.set(pos, repeated);
    const current = itemNumber(this.edited, node);
    const restored = former !== null && this.restores.has(former.delimiter);
    if (restored && !needsOne(this.edited, node, previous)) this.unneeded.add(former.delimiter);
    if (former && !restored && previous && this.keepsPlace(former, previous)) return;
    const target = this.numberFor(node, previous, repeated, former !== null && !restored ? former : null);
    if (current === null || target === null || target === current) return;
    const change = renumbering(this.edited, pos, digitsAt(this.edited, pos).length, writtenNumber(this.edited, node, target), canCarry(this.edited, node, target));
    if (!change) return;
    this.pending.push(...change);
    this.given.set(pos, target);
  }

  /** Whether `former` stands after the item it stood after before the
   *  edit, `previous`, which keeps its number: then it keeps its own. */
  private keepsPlace(former: Former, previous: ItemNode): boolean {
    const mark = markOf(previous);
    const before = this.formerAt.get(mark);
    return before !== undefined && before.delimiter === former.previous && !this.given.has(mark) && !this.restores.has(before.delimiter);
  }

  /** A former at `pos` reads as text: one to restore, or, restored, one
   *  that is still not an item. */
  private readsAsText(pos: number, former: Former): void {
    if (this.restores.has(former.delimiter)) {
      this.unneeded.add(former.delimiter);
      return;
    }
    const change = restoring(this.edited, pos);
    if (change) this.toRestore.set(former.delimiter, change);
  }

  /**
   * The number `node` reads as in the edited document. Only 1 starts a list
   * under text GitHub reads as a paragraph, which takes in the items under
   * it whose first line is empty. An item that stood there before the edit,
   * `kept` in its place, under text the edit left alone, is as it was.
   */
  private numberFor(node: ItemNode, previous: ItemNode | null, repeated: boolean, kept: Former | null): number | null {
    const text = this.textAbove(node);
    const moved = kept === null || (previous ? false : !kept.first);
    if (text !== null && (moved || this.editReaches(text, markOf(node)))) return 1;
    if (!previous) return itemNumber(this.edited, node);
    const number = this.given.get(markOf(previous)) ?? itemNumber(this.edited, previous);
    return number === null || repeated ? number : number + 1;
  }

  /** Where the text GitHub reads as one paragraph right above `item`, in
   *  the block it stands in, starts: paragraph text, with the items under
   *  it that read as more of it. Null where `item` is not right under such
   *  text. */
  private textAbove(item: ItemNode): number | null {
    const above = this.blockAbove(item);
    return typeof above === "number" || above === null ? above : this.textOf(above);
  }

  /** What stands right above `item` in its block: where paragraph text
   *  there starts, the item there, or null. */
  private blockAbove(item: ItemNode): number | ItemNode | null {
    const line = this.edited.doc.lineAt(markOf(item));
    if (line.number === 1 || /^[\s>]*$/.test(this.edited.doc.line(line.number - 1).text)) return null;
    const previous = itemBefore(item);
    if (previous) return previous;
    let block = item.parent!.prevSibling;
    while (block?.name === "QuoteMark") block = block.prevSibling;
    if (!block || this.edited.doc.lineAt(block.to).number !== line.number - 1) return null;
    if (PARAGRAPHS.has(block.name)) return block.from;
    let last = block.name.endsWith("List") ? block.lastChild : null;
    while (last && last.name !== "ListItem") last = last.prevSibling;
    return last;
  }

  /** Where the paragraph text `item` is more of starts: an item whose
   *  first line is empty cannot interrupt a paragraph. Null where `item`
   *  reads as an item to GitHub. A run of empty items is read upward in
   *  one pass, and each of them keeps the answer. */
  private textOf(item: ItemNode): number | null {
    const run: number[] = [];
    let start: number | null = null;
    for (let at: ItemNode | null = item; at; ) {
      const mark = markOf(at);
      const known = this.textStarts.get(mark);
      if (known !== undefined) {
        start = known;
        break;
      }
      run.push(mark);
      if (!/^\S*\s*$/.test(this.edited.sliceDoc(mark, this.edited.doc.lineAt(mark).to))) break;
      const above = this.blockAbove(at);
      if (above === null || typeof above === "number") {
        start = above;
        break;
      }
      at = above;
    }
    for (const mark of run) this.textStarts.set(mark, start);
    return start;
  }

  /** Whether the original changes reach into `from`..`to` of `edited`. */
  private editReaches(from: number, to: number): boolean {
    for (let i = 0; i < this.edits.length; i += 2) if (this.edits[i] <= to && this.edits[i + 1] >= from) return true;
    return false;
  }

  /** The original `changes` with the restores and every number given. */
  result(changes: ChangeSet): ChangeSet {
    const restored = this.restoreSet ? changes.compose(this.restoreSet) : changes;
    return restored.compose(this.edited.changes(this.pending));
  }

  /** The numbers given, as changes to the edited document; a walk that
   *  numbers only new items restores none. */
  numbers(): ChangeSpec[] {
    return this.pending;
  }
}

/** The items of `item`'s outermost list and the lists right after it, in
 *  document order, and where the last of those lists ends. A bullet list
 *  between can join the text above as an ordered one can; where the lists
 *  end a quote, the lists right after the quote are next. */
function itemsAround(item: ItemNode): { items: ItemNode[]; end: number } {
  let outer: ItemNode = item.parent!;
  for (let node = outer.parent; node && (node.name === "ListItem" || node.name.endsWith("List")); node = node.parent) outer = node;
  const lists = [outer];
  for (let block: ItemNode | null = outer; block; ) {
    let next: ItemNode | null = block.nextSibling;
    for (; next && (next.name.endsWith("List") || next.name === "QuoteMark"); next = next.nextSibling) {
      if (next.name !== "QuoteMark") lists.push(next);
    }
    block = !next && block.parent?.name === "Blockquote" ? block.parent : null;
  }
  const items: ItemNode[] = [];
  for (const list of lists) collectItems(list, items);
  return { items, end: lists[lists.length - 1].to };
}

/** Where the delimiter of the marker at `mark` stands, past its digits. */
function delimiterAt(state: EditorState, mark: number): number {
  return mark + (/^\d*/.exec(state.sliceDoc(mark, mark + 10))![0].length);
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

/** The changes that write the number `written` over the marker's `digits`
 *  at `pos`: with its width where it `fits`, or narrower with spaces after
 *  the marker that keep its text where it stands. Null where neither can. */
function renumbering(state: EditorState, pos: number, digits: number, written: string, fits: boolean): ChangeSpec[] | null {
  const pad = fits ? 0 : padFor(state, pos, written);
  if (pad === null) return null;
  const spaces = pad > 0 ? [{ from: pos + digits + 1, insert: " ".repeat(pad) }] : [];
  return [{ from: pos, to: pos + digits, insert: written }, ...spaces];
}

/** The digits of the marker at `pos`. */
function digitsAt(state: EditorState, pos: number): string {
  return /^\d*/.exec(state.sliceDoc(pos, state.doc.lineAt(pos).to))![0];
}

/** The changes that number the marker at `pos`, which reads as text, 1,
 *  keeping its text where it stands where spaces after the marker can;
 *  null where it is 1 already or neither width keeps it. */
function restoring(state: EditorState, pos: number): ChangeSpec[] | null {
  const line = state.doc.lineAt(pos);
  const digits = MARKER.exec(state.sliceDoc(pos, line.to))?.[1];
  if (!digits || digits === "1") return null;
  const marker = /^[.)][ \t]*/.exec(state.sliceDoc(pos + digits.length, line.to))![0];
  const next = nextTextColumn(state, line.number);
  const fits = digits.length === 1 || next === null || next < columns(state.sliceDoc(line.from, pos) + "1" + marker);
  return renumbering(state, pos, digits.length, "1", fits);
}

/** Whether `item`, which reads as an item, does only because it is
 *  numbered 1: it starts its list under paragraph text, where the editor
 *  lets another number start one only inside an ordered list, and an empty
 *  item inside any list. */
function needsOne(state: EditorState, item: ItemNode, previous: ItemNode | null): boolean {
  if (previous || !paragraphRightAbove(state, item)) return false;
  const empty = isEmpty(item);
  for (let node = item.parent!.parent; node; node = node.parent) {
    if (node.name === "OrderedList" || (empty && node.name === "BulletList")) return false;
  }
  return true;
}

/** Whether `item` holds nothing but its marker. */
function isEmpty(item: ItemNode): boolean {
  return item.firstChild?.nextSibling === null;
}

/** The paragraph text right above `item`, the first of its list, in the
 *  block its list stands in. */
function paragraphRightAbove(state: EditorState, item: ItemNode): ItemNode | null {
  let node = item.parent!.prevSibling;
  while (node?.name === "QuoteMark") node = node.prevSibling;
  if (!node || !PARAGRAPHS.has(node.name)) return null;
  return state.doc.lineAt(node.to).number === state.doc.lineAt(markOf(item)).number - 1 ? node : null;
}
