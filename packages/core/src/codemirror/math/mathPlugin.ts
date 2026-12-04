import { type EditorState, type Range, StateField, type Text, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { docTree, inCode } from "../core/codeContext";
import { type Span } from "../core/editedBlocks";
import { contentWidget } from "../core/contentWidget";
import { treeEdits } from "../core/treeEdits";
import { DISPLAY_LINE_RE, INLINE_MATH_RE, isLoneMark, type MathLines, mathLinesAfter, mathLinesOf } from "./mathLines";
import { MathWidget } from "./mathWidget";

export { INLINE_MATH_RE } from "./mathLines";

type Tree = ReturnType<typeof docTree>;

/** A line of the document: where it starts and ends, and its text. */
interface TextLine {
  from: number;
  to: number;
  text: string;
}

/**
 * The math of a document. Lone `$$` lines pair in turn from the top, so at
 * most the last one is left open: `unclosed` is where it starts. `blocks`
 * holds the display blocks alone, which `decorations` holds too.
 */
type Marks = { decorations: DecorationSet; atomic: DecorationSet; blocks: DecorationSet; unclosed: number | null; lines: MathLines };

const widgetOver = (tex: string, display: boolean, block = false): Decoration =>
  block ? Decoration.replace({ widget: new MathWidget(tex, display), block: true }) : contentWidget(new MathWidget(tex, display));

/** A lone `$$` line opens or closes a block only in prose: inside a code
 *  block it is literal text. */
const isBlockMark = (tree: Tree, line: TextLine): boolean => isLoneMark(line.text) && !inCode(tree, line.from + line.text.indexOf("$"));

/** The math of one line: `$$ … $$` filling it, or `$ … $` in its text. */
function lineMath(tree: Tree, line: TextLine): Range<Decoration>[] {
  const single = line.text.match(DISPLAY_LINE_RE);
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

const blockOver = (doc: Text, open: TextLine, close: TextLine): Range<Decoration> =>
  widgetOver(doc.sliceString(open.to, close.from).trim(), true, true).range(open.from, close.to);

/** What reading a stretch of the document found. */
interface Read {
  ranges: Range<Decoration>[];
  /** The lone `$$` line left open at its end, if any. */
  open: TextLine | null;
  /** Whether it held a lone `$$` line. */
  hadMark: boolean;
}

/** The math of the lines `[from, to]`, with nothing open above them. A
 *  lone `$$` left open at the end closes nothing: the lines after it are
 *  read as prose, as no `$$` below them closes it either. */
function readLines(doc: Text, tree: Tree, lines: MathLines, from: number, to: number): Read {
  const ranges: Range<Decoration>[] = [];
  let open: TextLine | null = null;
  let inside: TextLine[] = [];
  let hadMark = false;
  lines.between(from, to, (lineFrom, lineTo) => {
    if (lineFrom < from) return;
    const line = { from: lineFrom, to: lineTo, text: doc.sliceString(lineFrom, lineTo) };
    if (isBlockMark(tree, line)) {
      hadMark = true;
      if (open) ranges.push(blockOver(doc, open, line));
      open = open ? null : line;
      inside = [];
    } else if (open) inside.push(line);
    else ranges.push(...lineMath(tree, line));
  });
  for (const line of inside) ranges.push(...lineMath(tree, line));
  return { ranges, open, hadMark };
}

const isBlock = (range: Range<Decoration>): boolean => range.value.spec.block === true;

/** `marks` with what stood in `[from, to]` replaced by `read`. */
function replaced(marks: Marks, from: number, to: number, read: Read, unclosed: number | null): Marks {
  const outside = (rangeFrom: number, rangeTo: number) => rangeTo < from || rangeFrom > to;
  const decorations = marks.decorations.update({ filterFrom: from, filterTo: to, filter: outside, add: read.ranges, sort: true });
  const blocks = marks.blocks.update({ filterFrom: from, filterTo: to, filter: outside, add: read.ranges.filter(isBlock), sort: true });
  return { decorations, atomic: decorations, blocks, unclosed, lines: marks.lines };
}

/** The whole lines of `span`, widened to the blocks across its edges, so
 *  nothing is open at its start but what `unclosed` leaves open. */
function regionOf(marks: Marks, doc: Text, span: Span): Span {
  let from = doc.lineAt(Math.min(span.from, doc.length)).from;
  let to = doc.lineAt(Math.min(span.to, doc.length)).to;
  marks.blocks.between(from, from, (blockFrom) => void (from = Math.min(from, blockFrom)));
  marks.blocks.between(to, to, (_blockFrom, blockTo) => void (to = Math.max(to, blockTo)));
  return { from, to };
}

function hasBlockAfter(marks: Marks, pos: number, end: number): boolean {
  let found = false;
  marks.blocks.between(pos + 1, end, () => {
    found = true;
    return false;
  });
  return found;
}

/**
 * `marks` with the math of `span` read again. Lone `$$` lines pair in turn
 * from the top, so an edit can pair every one below it differently, and
 * what stood between them changes kind. That happens only when the region
 * read leaves a `$$` open where nothing was before and a `$$` below closes
 * it; then everything below is read again, as an opened fence changes
 * everything below it. Otherwise the pairs below stand: a block left open
 * where one was open before is the last, and one closed where one was open
 * leaves prose below it, as before.
 */
function readSpan(marks: Marks, doc: Text, tree: Tree, span: Span): { marks: Marks; below: boolean } {
  let { from, to } = regionOf(marks, doc, span);
  const openAbove = marks.unclosed !== null && marks.unclosed < from;
  let read = readLines(doc, tree, marks.lines, from, to);
  // The first lone `$$` here closes the one left open above.
  if (openAbove && read.hadMark) {
    from = marks.unclosed as number;
    read = readLines(doc, tree, marks.lines, from, to);
  }
  const wasOpen = marks.unclosed !== null && marks.unclosed <= to;
  const isOpen = read.open !== null || (openAbove && !read.hadMark);
  if (!wasOpen && isOpen && (hasBlockAfter(marks, to, doc.length) || (marks.unclosed !== null && marks.unclosed > to))) {
    const rest = readLines(doc, tree, marks.lines, from, doc.length);
    return { marks: replaced(marks, from, doc.length, rest, rest.open?.from ?? null), below: true };
  }
  const unclosed = isOpen ? (read.open?.from ?? marks.unclosed) : wasOpen ? null : marks.unclosed;
  return { marks: replaced(marks, from, to, read, unclosed), below: false };
}

function readAll(state: EditorState, tree: Tree, lines: MathLines): Marks {
  const read = readLines(state.doc, tree, lines, 0, state.doc.length);
  const decorations = Decoration.set(read.ranges, true);
  return { decorations, atomic: decorations, blocks: Decoration.set(read.ranges.filter(isBlock), true), unclosed: read.open?.from ?? null, lines };
}

/** The math of `state`, read from nothing. */
export const computeDecorations = (state: EditorState): Marks => readAll(state, docTree(state), mathLinesOf(state.doc));

/**
 * Math after a transaction, from the math before it. Reading the whole
 * document again on every key costs time in step with its length, so the
 * lines that can hold math are kept (`mathLines.ts`), and of those only the
 * ones in what `treeEdits` names are read again.
 */
function mathAfter(value: Marks, tr: Transaction): Marks {
  const edits = tr.state.field(treeEdits);
  if (!tr.docChanged && edits.spans?.length === 0) return value;
  const lines = mathLinesAfter(value.lines, tr);
  if (!edits.spans) return readAll(tr.state, edits.tree, lines);
  const mapped = tr.docChanged ? value.decorations.map(tr.changes) : value.decorations;
  let marks: Marks = {
    decorations: mapped,
    atomic: mapped,
    blocks: tr.docChanged ? value.blocks.map(tr.changes) : value.blocks,
    unclosed: value.unclosed === null ? null : tr.changes.mapPos(value.unclosed, -1),
    lines,
  };
  for (const span of [...edits.spans].sort((a, b) => a.from - b.from)) {
    const next = readSpan(marks, tr.state.doc, edits.tree, span);
    marks = next.marks;
    if (next.below) break;
  }
  return marks;
}

export const mathPlugin = StateField.define<Marks>({
  create: (state) => computeDecorations(state),
  update: mathAfter,
  provide: (field) => [
    treeEdits,
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field, false)?.atomic ?? Decoration.none),
  ],
});
