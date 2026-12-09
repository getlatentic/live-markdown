import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Line, type Range, StateField, type Text, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { docTree, inCode } from "../core/codeContext";
import { blockStartAt, editedBlocks, type Span } from "../core/editedBlocks";
import { MathWidget } from "./mathWidget";

export const INLINE_MATH_RE = /(?<![\\$])\$(?!\s)([^\n$]+?)(?<!\s)\$(?!\d)/g;

type Tree = ReturnType<typeof docTree>;
/**
 * The math drawn, read from the lines the tree covered when it reached
 * `parsedTo`: only the tree tells code from prose, so later lines are read
 * as the parse reaches them. `open` is a lone `$$` that no line read so far
 * closes; its lines are read as text until one does.
 */
type Marks = { decorations: DecorationSet; atomic: DecorationSet; parsedTo: number; open: number | null };

const widgetOver = (tex: string, display: boolean, block = false): Decoration => Decoration.replace({ widget: new MathWidget(tex, display), ...(block ? { block: true } : {}) });

/** A lone `$$` line opens or closes a block only in prose: inside a code
 *  block it is literal text. */
const isBlockMark = (tree: Tree, line: Line): boolean => line.text.trim() === "$$" && !inCode(tree, line.from + line.text.indexOf("$"));

const SINGLE_LINE_BLOCK = /^\$\$(.+)\$\$\s*$/;

/** The math of one line: `$$ … $$` filling it, or `$ … $` in its text. */
function lineMath(tree: Tree, line: Line): Range<Decoration>[] {
  const single = line.text.match(SINGLE_LINE_BLOCK);
  if (single && !inCode(tree, line.from)) return [widgetOver(single[1], true).range(line.from, line.to)];
  const found: Range<Decoration>[] = [];
  INLINE_MATH_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_MATH_RE.exec(line.text)) !== null) {
    const from = line.from + m.index;
    const to = from + m[0].length;
    if (inCode(tree, from) || inCode(tree, to - 1)) continue;
    found.push(widgetOver(m[1], false).range(from, to));
  }
  return found;
}

/** The number of the lone `$$` line up to line `last` that closes the
 *  block line `open` opens, or null when none does. */
function closingMark(doc: Text, tree: Tree, open: number, last: number): number | null {
  for (let number = open + 1; number <= last; number++) {
    if (isBlockMark(tree, doc.line(number))) return number;
  }
  return null;
}

/** The last line the tree covers whole. */
const coveredLines = (doc: Text, tree: Tree): number => (tree.length >= doc.length ? doc.lines : doc.lineAt(tree.length).number - 1);

/**
 * The math of lines `first` to `last`, where `first` is outside any block
 * of math, and the lone `$$` among them that none below closes, if any.
 */
function readRange(doc: Text, tree: Tree, first: number, last: number): { ranges: Range<Decoration>[]; open: number | null } {
  const ranges: Range<Decoration>[] = [];
  let open: number | null = null;
  for (let number = first; number <= last; number++) {
    const line = doc.line(number);
    // A block crosses line breaks, so it must be a `block: true` replacement
    // and is delivered via a StateField: CM6 forbids a plugin-supplied or a
    // non-block replace from covering a line break.
    const mark = isBlockMark(tree, line);
    const close = mark ? closingMark(doc, tree, number, last) : null;
    if (close !== null) {
      const closeLine = doc.line(close);
      ranges.push(widgetOver(doc.sliceString(line.to, closeLine.from).trim(), true, true).range(line.from, closeLine.to));
      number = close;
      continue;
    }
    if (mark && open === null) open = line.from;
    ranges.push(...lineMath(tree, line));
  }
  return { ranges, open };
}

const marks = (set: DecorationSet, parsedTo: number, open: number | null): Marks => ({ decorations: set, atomic: set, parsedTo, open });

export function computeDecorations(state: EditorState): Marks {
  const tree = docTree(state);
  const { ranges, open } = readRange(state.doc, tree, 1, coveredLines(state.doc, tree));
  return marks(Decoration.set(ranges, true), tree.length, open);
}

/** A line of `[from, to]` is a lone `$$`: it may open or close a block, and
 *  that pairs every `$$` below it again. */
function holdsBlockMark(doc: Text, { from, to }: Span): boolean {
  const last = doc.lineAt(Math.min(to, doc.length)).number;
  for (let number = doc.lineAt(Math.min(from, doc.length)).number; number <= last; number++) {
    if (doc.line(number).text.trim() === "$$") return true;
  }
  return false;
}

/** `kept` with lines `first` to `last` read again, or null when a block
 *  of math lies there, which a change may pair otherwise. */
function readLines(kept: DecorationSet, doc: Text, tree: Tree, first: number, last: number): DecorationSet | null {
  const from = doc.line(first).from;
  const to = doc.line(last).to;
  let inBlock = false;
  kept.between(from, to, (_from, _to, decoration) => void (inBlock ||= decoration.spec.block === true));
  if (inBlock) return null;
  const read: Range<Decoration>[] = [];
  for (let number = first; number <= last; number++) read.push(...lineMath(tree, doc.line(number)));
  return kept.update({ filterFrom: from, filterTo: to, filter: (rangeFrom, rangeTo) => rangeTo < from || rangeFrom > to, add: read, sort: true });
}

/**
 * `value` with the lines the parse reached past `value.parsedTo` read, from
 * the start of the top-level block there, which the parse may have read
 * otherwise, or from a block of math across it. When those lines close the
 * `open` block, its lines are read again from it.
 */
function readReached(value: Marks, doc: Text, tree: Tree): Marks {
  const last = coveredLines(doc, tree);
  let from = doc.lineAt(Math.min(blockStartAt(tree, value.parsedTo), doc.length)).from;
  value.decorations.between(from, from, (start, _end, decoration) => void (decoration.spec.block === true && start < from && (from = start)));
  let open = value.open !== null && value.open < from ? value.open : null;
  if (open !== null && closingMark(doc, tree, doc.lineAt(from).number - 1, last) !== null) {
    from = open;
    open = null;
  }
  const read = readRange(doc, tree, doc.lineAt(from).number, last);
  const set = value.decorations.update({ filterFrom: from, filterTo: doc.length, filter: (_start, end) => end < from, add: read.ranges, sort: true });
  return marks(set, tree.length, open ?? read.open);
}

/**
 * Math after a transaction, from the math before it. Reading the whole
 * document again on every key costs time in step with its length, so only
 * the lines of the blocks around the edit are read again (`editedBlocks`),
 * and the lines the parse has reached since. Blocks of `$$` pair from the
 * top of the document, so an edit that touches one, or a lone `$$`, reads
 * everything again.
 */
function mathAfter(value: Marks, tr: Transaction): Marks {
  const doc = tr.state.doc;
  if (!tr.docChanged) {
    const tree = syntaxTree(tr.state);
    return tree.length > value.parsedTo ? readReached(value, doc, tree) : value;
  }
  const tree = docTree(tr.state);
  const last = coveredLines(doc, tree);
  let kept: DecorationSet | null = value.decorations.map(tr.changes);
  let reachesEnd = false;
  for (const { old, now } of editedBlocks(tr, syntaxTree(tr.startState), tree)) {
    if (holdsBlockMark(tr.startState.doc, old) || holdsBlockMark(doc, now)) return computeDecorations(tr.state);
    const first = doc.lineAt(Math.min(now.from, doc.length)).number;
    const end = doc.lineAt(Math.min(now.to, doc.length)).number;
    reachesEnd ||= end > last;
    if (first > Math.min(end, last)) continue;
    kept = readLines(kept, doc, tree, first, Math.min(end, last));
    if (!kept) return computeDecorations(tr.state);
  }
  const parsedTo = tr.changes.mapPos(Math.min(value.parsedTo, tr.startState.doc.length), -1);
  const open = value.open === null ? null : tr.changes.mapPos(value.open, 1);
  const moved = marks(kept, parsedTo, open);
  // What lies past the end of the parse was read with the tree before the
  // edit, which an edit reaching that end may have changed.
  return tree.length > parsedTo || reachesEnd ? readReached(moved, doc, tree) : moved;
}

export const mathPlugin = StateField.define<Marks>({
  create: (state) => computeDecorations(state),
  update: mathAfter,
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field, false)?.atomic ?? Decoration.none),
  ],
});
