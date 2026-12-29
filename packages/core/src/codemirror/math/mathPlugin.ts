import { type EditorState, type Range, StateField, type Text, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { drawnBlocks } from "../core/drawnBlocks";
import { docTree, inCode } from "../core/codeContext";
import { type Span } from "../core/editedBlocks";
import { contentWidget } from "../core/contentWidget";
import { parsedSoFar } from "../core/treeAt";
import { treeEdits } from "../core/treeEdits";
import { visitRange } from "../core/visitRange";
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
type Marks = {
  decorations: DecorationSet;
  atomic: DecorationSet;
  blocks: DecorationSet;
  unclosed: number | null;
  lines: MathLines;
  /** The lines edits touched since the math was last read. */
  touched: readonly Span[];
  /** Whether one of those edits could have moved code spans, or blocks,
   *  beyond the lines it touched. */
  reaching: boolean;
};

const widgetOver = (tex: string, display: boolean, block = false): Decoration =>
  block ? Decoration.replace({ widget: new MathWidget(tex, display), block: true }) : contentWidget(new MathWidget(tex, display));

const inHtml = (tree: Tree, pos: number): boolean => {
  let node: ReturnType<Tree["resolveInner"]> | null = tree.resolveInner(pos, 1);
  while (node && !/^(?:HTML|Comment|ProcessingInstruction)Block$/.test(node.name)) node = node.parent;
  return node !== null;
};

/** Whether a `$` at `pos` can be of a formula on lines of its own: in a block
 *  of code or HTML it is literal text. */
export const inProse = (tree: Tree, pos: number): boolean => !inCode(tree, pos) && !inHtml(tree, pos);

/** A lone `$$` line opens or closes a block only in prose. */
const isBlockMark = (tree: Tree, line: TextLine): boolean => isLoneMark(line.text) && inProse(tree, line.from + line.text.indexOf("$"));

/** The math of one line: `$$ … $$` filling it, or `$ … $` in its text. */
function lineMath(tree: Tree, line: TextLine): Range<Decoration>[] {
  const single = line.text.match(DISPLAY_LINE_RE);
  if (single && inProse(tree, line.from)) return [widgetOver(single[1], true).range(line.from, line.to)];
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
  return { ...marks, decorations, atomic: decorations, blocks, unclosed };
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
  const blocks = Decoration.set(read.ranges.filter(isBlock), true);
  return { decorations, atomic: decorations, blocks, unclosed: read.open?.from ?? null, lines, touched: [], reaching: false };
}

/** The math of `state`, read from nothing. */
export const computeDecorations = (state: EditorState): Marks => readAll(state, docTree(state), mathLinesOf(state.doc));

/** Text whose typing or deletion can pair backticks differently, or open or
 *  close an HTML tag or autolink that hides them, anywhere in a paragraph;
 *  or join or split lines. */
const REACHING_TEXT = /[`~\\<>"'\n]/;

/** Characters that change what their neighbour means: a backslash escapes
 *  the character after it, and backticks and tildes count in runs. */
const BINDS_NEIGHBOUR = /[`~\\]/;

/** Inline nodes whose text is not code even where it holds a backtick: a
 *  link's destination or label, a bare URL, a superscript or subscript, a
 *  tag's attributes. A key that makes or breaks one pairs that backtick
 *  differently, and a link or tag can span lines. */
const HIDES_BACKTICKS = new Set(["HTMLTag", "Comment", "ProcessingInstruction", "Autolink", "Link", "Image", "URL", "Superscript", "Subscript"]);

/** Whether `tree` has a node on `[from, to]` that hides a backtick of `doc`.
 *  One with no backtick in it hides nothing, so a key there stays cheap. */
function hidesBackticksOn(tree: Tree, doc: Text, from: number, to: number): boolean {
  let found = false;
  visitRange(tree, from, to, (node) => {
    if (HIDES_BACKTICKS.has(node.name) && doc.sliceString(node.from, node.to).includes("`")) found = true;
    return !found;
  });
  return found;
}

/**
 * Whether `tr` can change the math of lines it does not touch. Within one
 * paragraph a line's math depends on the line and on which of its `$` fall
 * in code, and code spans move only when backticks pair differently: by a
 * backtick, a backslash before one, a link, tag or autolink around one, text
 * typed or deleted beside a backslash or backtick, or the paragraph's lines
 * changing. An edit no paragraph held, such as one that breaks a list
 * marker or fills a blank line, can join lines to a paragraph; so can one
 * the tree before it does not reach, since no paragraph there holds it. The
 * tree after the edit is asked about links, tags and new blocks once it
 * reaches the edit (`partsToRead`).
 */
function reachesBeyondItsLines(tr: Transaction): boolean {
  const before = parsedSoFar(tr.startState).tree;
  let reaching = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (reaching) return;
    const doc = tr.startState.doc;
    const neighbours = doc.sliceString(Math.max(0, fromA - 1), fromA) + doc.sliceString(toA, Math.min(doc.length, toA + 1));
    reaching =
      REACHING_TEXT.test(doc.sliceString(fromA, toA)) ||
      REACHING_TEXT.test(inserted.toString()) ||
      BINDS_NEIGHBOUR.test(neighbours) ||
      !inParagraph(before, fromA, toA) ||
      hidesBackticksOn(before, doc, doc.lineAt(fromA).from, doc.lineAt(toA).to);
  });
  return reaching;
}

/** Whether one paragraph of `tree` holds all of `from`..`to`. */
function inParagraph(tree: Tree, from: number, to: number): boolean {
  for (const side of [1, -1] as const) {
    for (let node: ReturnType<Tree["resolveInner"]> | null = tree.resolveInner(from, side); node; node = node.parent) {
      if (node.name === "Paragraph" && node.from <= from && node.to >= to) return true;
    }
  }
  return false;
}

/** The lines `tr` touched, in the document after it, with `touched` moved
 *  through it. */
function touchedAfter(touched: readonly Span[], tr: Transaction): Span[] {
  const doc = tr.state.doc;
  const spans = touched.map((span) => ({ from: tr.changes.mapPos(span.from, -1), to: tr.changes.mapPos(span.to, 1) }));
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => void spans.push({ from: doc.lineAt(fromB).from, to: doc.lineAt(toB).to }));
  return spans;
}

/** Whether `span` holds one paragraph and no other block: it may run on
 *  past the paragraph's end, over line breaks, to where the next block
 *  starts or the document ends. */
function inOneParagraph(tree: Tree, span: Span): boolean {
  for (let node: ReturnType<Tree["resolveInner"]> | null = tree.resolveInner(span.from, 1); node; node = node.parent) {
    if (node.name === "Paragraph") return node.from <= span.from && !blockStartsIn(tree, node.to, span.to);
  }
  return false;
}

/** Whether a block starts after `from` and before `to`. */
function blockStartsIn(tree: Tree, from: number, to: number): boolean {
  if (to <= from) return false;
  let found = false;
  visitRange(tree, from, to, (node) => {
    if (node.from > from && node.from < to && node.type.is("Block")) found = true;
    return !found;
  });
  return found;
}

/**
 * What to read of `span`: the lines edits touched in it, when it is one
 * paragraph, no edit reached beyond its lines and no link, tag or autolink
 * on them hides a backtick now; otherwise all of it.
 */
function partsToRead(marks: Marks, doc: Text, tree: Tree, span: Span): Span[] {
  if (marks.reaching || !inOneParagraph(tree, span)) return [span];
  const parts = marks.touched.filter((part) => part.to >= span.from && part.from <= span.to);
  if (!parts.length || parts.some((part) => hidesBackticksOn(tree, doc, part.from, part.to))) return [span];
  return parts.map((part) => ({ from: Math.max(part.from, span.from), to: Math.min(part.to, span.to) }));
}

/**
 * Math after a transaction, from the math before it. Reading the whole
 * document again on every key costs time in step with its length, so the
 * lines that can hold math are kept (`mathLines.ts`), and of those only the
 * ones in what `treeEdits` names are read again: in a paragraph, only the
 * lines an edit touched, unless it could move code spans beyond them.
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
    touched: tr.docChanged ? touchedAfter(value.touched, tr) : value.touched,
    reaching: value.reaching || (tr.docChanged && reachesBeyondItsLines(tr)),
  };
  // While no tree decides the edits, what they touched waits with them.
  if (!edits.spans.length) return marks;
  const parts = edits.spans.flatMap((span) => partsToRead(marks, tr.state.doc, edits.tree, span));
  for (const part of parts.sort((a, b) => a.from - b.from)) {
    const next = readSpan(marks, tr.state.doc, edits.tree, part);
    marks = next.marks;
    if (next.below) break;
  }
  return { ...marks, touched: [], reaching: false };
}

export const mathPlugin = StateField.define<Marks>({
  create: (state) => computeDecorations(state),
  update: mathAfter,
  provide: (field) => [
    treeEdits,
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field, false)?.atomic ?? Decoration.none),
    drawnBlocks.of((state) => state.field(field, false)?.atomic ?? Decoration.none),
  ],
});
