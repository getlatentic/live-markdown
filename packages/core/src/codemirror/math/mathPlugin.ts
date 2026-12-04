import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Line, type Range, StateField, type Text, type Transaction } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { docTree, inCode } from "../core/codeContext";
import { editedBlocks, type Span } from "../core/editedBlocks";
import { contentWidget } from "../core/contentWidget";
import { MathWidget } from "./mathWidget";

export const INLINE_MATH_RE = /(?<![\\$])\$(?!\s)([^\n$]+?)(?<!\s)\$(?!\d)/g;

type Tree = ReturnType<typeof docTree>;
/** The math of a document, and the start of its last lone `$$` line when
 *  no line below closes it. Lone `$$` lines pair in turn from the top, so at
 *  most the last one is left open. */
type Marks = { decorations: DecorationSet; atomic: DecorationSet; unclosed: number | null };

const widgetOver = (tex: string, display: boolean, block = false): Decoration =>
  block ? Decoration.replace({ widget: new MathWidget(tex, display), block: true }) : contentWidget(new MathWidget(tex, display));

/** A lone `$$` line opens or closes a block only in prose: inside a code
 *  block it is literal text. */
const isBlockMark = (tree: Tree, line: Line): boolean => line.text.trim() === "$$" && !inCode(tree, line.from + line.text.indexOf("$"));

/** The math of one line: `$$ … $$` filling it, or `$ … $` in its text. */
function lineMath(tree: Tree, line: Line): Range<Decoration>[] {
  const single = line.text.match(/^\$\$(.+)\$\$\s*$/);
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

/** The number of the lone `$$` line that closes the block `open` opens, or
 *  null when none does. */
function closingMark(doc: Text, tree: Tree, open: number): number | null {
  for (let number = open + 1; number <= doc.lines; number++) {
    if (isBlockMark(tree, doc.line(number))) return number;
  }
  return null;
}

const marks = (ranges: Range<Decoration>[], unclosed: number | null): Marks => {
  const set = Decoration.set(ranges, true);
  return { decorations: set, atomic: set, unclosed };
};

const blockOver = (doc: Text, open: Line, close: Line): Range<Decoration> =>
  widgetOver(doc.sliceString(open.to, close.from).trim(), true, true).range(open.from, close.to);

export function computeDecorations(state: EditorState): Marks {
  const ranges: Range<Decoration>[] = [];
  const doc = state.doc;
  const tree = docTree(state);
  let unclosed: number | null = null;
  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number);
    // A block crosses line breaks, so it must be a `block: true` replacement
    // and is delivered via a StateField: CM6 forbids a plugin-supplied or a
    // non-block replace from covering a line break.
    const close = isBlockMark(tree, line) ? closingMark(doc, tree, number) : null;
    if (close !== null) {
      ranges.push(blockOver(doc, line, doc.line(close)));
      number = close;
      continue;
    }
    if (isBlockMark(tree, line)) unclosed = line.from;
    ranges.push(...lineMath(tree, line));
  }
  return marks(ranges, unclosed);
}

/** The lines of `[from, to]` that hold a `$`: no other line can hold math.
 *  An edit inside a paragraph reads the whole paragraph again, so the text
 *  is searched for `$` instead of looked at line by line. */
function linesWithDollar(doc: Text, from: number, to: number): Line[] {
  const lines: Line[] = [];
  let pos = from;
  for (const cursor = doc.iterRange(from, to); !cursor.next().done; pos += cursor.value.length) {
    if (cursor.lineBreak) continue;
    for (let i = cursor.value.indexOf("$"); i >= 0; i = cursor.value.indexOf("$", i + 1)) {
      if (lines.length === 0 || lines[lines.length - 1].to < pos + i) lines.push(doc.lineAt(pos + i));
    }
  }
  return lines;
}

/** The whole lines of `span`, as positions. */
function linesOf(doc: Text, { from, to }: Span): Span {
  return { from: doc.lineAt(Math.min(from, doc.length)).from, to: doc.lineAt(Math.min(to, doc.length)).to };
}

/** The lone `$$` lines of `span`. */
function blockMarksIn(doc: Text, tree: Tree, { from, to }: Span): Line[] {
  return linesWithDollar(doc, from, to).filter((line) => isBlockMark(tree, line));
}

/** The math of the whole lines `[from, to]`, whose lone `$$` lines pair
 *  among themselves. */
function readLines(doc: Text, tree: Tree, from: number, to: number): Range<Decoration>[] {
  const read: Range<Decoration>[] = [];
  let open: Line | null = null;
  for (const line of linesWithDollar(doc, from, to)) {
    if (isBlockMark(tree, line)) {
      if (open) read.push(blockOver(doc, open, line));
      open = open ? null : line;
    } else if (!open) read.push(...lineMath(tree, line));
  }
  return read;
}

/** The tree reaches further than when the math was last read. What lay past
 *  it was read as prose, though the parser may now place it in code. */
function parserMovedOn(tr: Transaction): boolean {
  const before = syntaxTree(tr.startState).length;
  if (before >= tr.startState.doc.length) return false;
  return syntaxTree(tr.state).length > tr.changes.mapPos(before);
}

/**
 * Math after a transaction, from the math before it. Reading the whole
 * document again on every key costs time in step with its length, so only
 * the lines of the blocks around the edit are read again (`editedBlocks`).
 * Lone `$$` lines pair in turn from the top of the document. An edit that
 * leaves an even number of them in its span, none open above it and no block
 * across its edges, pairs them among themselves and leaves every pair below
 * as it was. Any other edit of a lone `$$` reads everything again.
 */
function mathAfter(value: Marks, tr: Transaction): Marks {
  if (parserMovedOn(tr)) return computeDecorations(tr.state);
  if (!tr.docChanged) return value;
  const doc = tr.state.doc;
  const tree = docTree(tr.state);
  const edited = editedBlocks(tr, docTree(tr.startState), tree);
  let kept = value.decorations.map(tr.changes);
  const unclosed = value.unclosed === null ? null : tr.changes.mapPos(value.unclosed, -1);
  for (const { old, now } of edited) {
    const { from, to } = linesOf(doc, now);
    let acrossEdge = false;
    kept.between(from, to, (blockFrom, blockTo, decoration) => void (acrossEdge ||= decoration.spec.block === true && (blockFrom < from || blockTo > to)));
    if (acrossEdge || tree.length < to) return computeDecorations(tr.state);
    const before = blockMarksIn(tr.startState.doc, docTree(tr.startState), linesOf(tr.startState.doc, old)).length;
    const after = blockMarksIn(doc, tree, { from, to }).length;
    const openAbove = unclosed !== null && unclosed < from;
    if (before % 2 !== 0 || after % 2 !== 0 || (after > 0 && openAbove)) return computeDecorations(tr.state);
    kept = kept.update({ filterFrom: from, filterTo: to, filter: (rangeFrom, rangeTo) => rangeTo < from || rangeFrom > to, add: readLines(doc, tree, from, to), sort: true });
  }
  return { decorations: kept, atomic: kept, unclosed };
}

export const mathPlugin = StateField.define<Marks>({
  create: (state) => computeDecorations(state),
  update: mathAfter,
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field, false)?.atomic ?? Decoration.none),
  ],
});
