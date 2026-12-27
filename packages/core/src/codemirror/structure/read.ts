/**
 * Read lines of a document as a region of the model. The syntax tree says
 * which containers each line is in (spec I3); the text says how each line
 * spells their prefixes. An item whose marker stands above the lines is
 * read from its marker's line alone, so reading costs what the lines do,
 * not what the lists around them do.
 */

import type { syntaxTree } from "@codemirror/language";
import type { EditorState, Line } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { type Container, type Item, type List, type ModelLine, type Quote, type Region, itemWidth, prefixSignature, signature } from "./model";

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]>;

const PARAGRAPHS: ReadonlySet<string> = new Set(["Paragraph", "Task"]);
/** The nodes whose children are blocks: a child that is no container is
 *  the leaf block its lines are in. */
const BLOCK_PARENTS: ReadonlySet<string> = new Set(["Document", "Blockquote", "ListItem"]);

/** What the tree says about the region's lines. */
interface Shape {
  containers: Container[][];
  leaves: string[];
  /** Where each container's mark starts on a line: a quote's `>`, an item's marker. */
  marks: Map<Container, Map<number, { from: number; to: number }>>;
  continuesParagraph: boolean[];
  /** The line is the first, or the last, of its leaf block. */
  startsLeaf: boolean[];
  endsLeaf: boolean[];
  /** The items whose markers stand above the region, outermost first,
   *  each with the containers its marker's line stands in. */
  above: { item: Item; node: Range; chain: Container[] }[];
}

type Range = { from: number; to: number };

/** The lines `first` to `last`. */
export function readSpan(state: EditorState, first: number, last: number): Region {
  const count = last - first + 1;
  const docLines = Array.from({ length: count }, (_, i) => state.doc.line(first + i));
  const range = { from: docLines[0].from, to: docLines[count - 1].to };
  const shape = readShape(state, range, docLines);
  for (const { node, chain } of shape.above) readMarkerLine(state, node, chain);
  const lines: ModelLine[] = [];
  for (let i = 0; i < count; i++) lines.push(readLine(docLines[i], shape, i));
  return { firstLine: first, count, lines };
}

/** The index in the region of the line a position is on: -1 above the
 *  region, `count` below it. The lines' starts are read once, so each
 *  position costs a binary search, not a lookup in the document. */
function lineIndexer(range: Range, docLines: readonly Line[]): (pos: number) => number {
  const count = docLines.length;
  const starts = docLines.map((line) => line.from);
  return (pos) => {
    if (pos < range.from) return -1;
    if (pos > range.to) return count;
    let low = 0;
    let high = count - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= pos) low = middle;
      else high = middle - 1;
    }
    return low;
  };
}

/** The containers, marks and leaves of the lines in `range`. A node that
 *  reaches past the range counts for the lines inside it. */
function readShape(state: EditorState, range: Range, docLines: readonly Line[]): Shape {
  const count = docLines.length;
  const shape: Shape = {
    containers: Array.from({ length: count }, () => []),
    leaves: new Array<string>(count).fill("blank"),
    marks: new Map(),
    continuesParagraph: new Array<boolean>(count).fill(false),
    startsLeaf: new Array<boolean>(count).fill(false),
    endsLeaf: new Array<boolean>(count).fill(false),
    above: [],
  };
  const lineOf = lineIndexer(range, docLines);
  const inRange = (from: number, to: number) => ({ start: Math.max(0, lineOf(from)), end: Math.min(count - 1, lineOf(to)) });
  const quotesSeen = new Array<number>(count).fill(0);
  const open: Container[] = [];
  const lists: List[] = [];
  const stack: (Container | List | null)[] = [];
  treeAt(state, range.to).iterate({
    from: range.from,
    to: range.to,
    enter: (node) => {
      const made = containerOf(state, node.node, lists, range);
      if (made && "kind" in made && made.kind === "item" && node.from < range.from) shape.above.push({ item: made, node: { from: node.from, to: node.to }, chain: [...open, made] });
      if (node.name === "QuoteMark" || node.name === "ListMark") {
        const line = lineOf(node.from);
        if (line >= 0 && line < count) markLine(shape, node, line, node.name === "ListMark" ? open[open.length - 1] : quoteOn(shape, line, quotesSeen));
      } else if (!made && BLOCK_PARENTS.has(node.node.parent?.name ?? "")) {
        markLeaf(shape, node.name, inRange(node.from, node.to), { first: lineOf(node.from), last: lineOf(node.to) });
        for (const mark of quoteMarksIn(node.node, range)) markLine(shape, mark, lineOf(mark.from), quoteOn(shape, lineOf(mark.from), quotesSeen));
        return false;
      }
      stack.push(made);
      if (made && "kind" in made) {
        open.push(made);
        const { start, end } = inRange(node.from, node.to);
        for (let i = start; i <= end; i++) shape.containers[i].push(made);
      }
    },
    leave: () => {
      const made = stack.pop();
      if (made && "kind" in made) open.pop();
      else if (made) lists.pop();
    },
  });
  return shape;
}

/** The quote marks in `range` of a leaf block, which its further lines start
 *  with. Looked for from the start of the range: a long paragraph has as many
 *  parts as it likes in front of it. */
function* quoteMarksIn(node: SyntaxNode, range: Range): Generator<Range> {
  for (let child = node.childAfter(range.from); child && child.from < range.to; child = child.nextSibling) {
    if (child.name === "QuoteMark") yield { from: child.from, to: child.to };
    else yield* quoteMarksIn(child, range);
  }
}

/** The quote, list or item `node` is, joined to the list it stands in. */
function containerOf(state: EditorState, node: SyntaxNode, lists: List[], range: Range): Container | List | null {
  if (node.name === "Blockquote") return { kind: "quote" } satisfies Quote;
  if (node.name === "BulletList" || node.name === "OrderedList") {
    const ordered = node.name === "OrderedList";
    const list: List = { ordered, items: [], startsBefore: node.from < range.from, endsAfter: node.to > range.to, opensRepeating: ordered && opensRepeating(state, node) };
    lists.push(list);
    return list;
  }
  if (node.name !== "ListItem") return null;
  const list = lists[lists.length - 1];
  const item: Item = { kind: "item", list, indent: 0, marker: "", padding: 1, markAt: null };
  list.items.push(item);
  return item;
}

/** Whether the first two items of `list` share a number. */
function opensRepeating(state: EditorState, list: SyntaxNode): boolean {
  const numbers: string[] = [];
  for (let item = list.firstChild; item && numbers.length < 2; item = item.nextSibling) {
    const mark = item.name === "ListItem" ? item.firstChild : null;
    if (mark?.name === "ListMark") numbers.push(String(Number(/^\d*/.exec(state.sliceDoc(mark.from, mark.to))![0])));
  }
  return numbers.length === 2 && numbers[0] === numbers[1];
}

/** A `>` on a further line of a quote is a child of the innermost block
 *  there: the k-th `>` on a line is the line's k-th quote's. */
function quoteOn(shape: Shape, line: number, seen: number[]): Container | undefined {
  let k = seen[line]++;
  for (const container of shape.containers[line]) if (container.kind === "quote" && k-- === 0) return container;
  return undefined;
}

function markLine(shape: Shape, node: Range, line: number, owner: Container | undefined): void {
  if (!owner) return;
  if (!shape.marks.has(owner)) shape.marks.set(owner, new Map());
  const at = shape.marks.get(owner)!;
  if (!at.has(line)) at.set(line, { from: node.from, to: node.to });
  if (owner.kind === "item" && owner.markAt === null) owner.markAt = node.from;
}

/** Lines `start` to `end` are part of the leaf block `name`, which goes
 *  from the region's line `first` to its line `last`, past the region where
 *  outside it. */
function markLeaf(shape: Shape, name: string, { start, end }: { start: number; end: number }, { first, last }: { first: number; last: number }): void {
  const leaf = PARAGRAPHS.has(name) ? "Paragraph" : name;
  for (let i = start; i <= end; i++) {
    shape.leaves[i] = leaf;
    if (leaf === "Paragraph" && i > first) shape.continuesParagraph[i] = true;
    shape.startsLeaf[i] = i === first;
    shape.endsLeaf[i] = i === last;
  }
}

/** Read the marker, indent and padding of the items in `chain` whose
 *  markers stand on the first line of `item`, the last of them, which is
 *  above the region. The line stands in the containers `chain`. */
function readMarkerLine(state: EditorState, item: Range, chain: Container[]): void {
  const line = state.doc.lineAt(item.from);
  const shape: Shape = { containers: [chain], leaves: ["blank"], marks: new Map(), continuesParagraph: [false], startsLeaf: [false], endsLeaf: [false], above: [] };
  const quotes = chain.filter((container) => container.kind === "quote");
  const items = chain.filter((container) => container.kind === "item");
  const itemStarts: number[] = [];
  let quote = 0;
  treeAt(state, line.to).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      if (node.name === "ListItem" && node.from <= item.from && node.to >= item.to) itemStarts.push(node.from);
      if (node.from < line.from) return;
      if (node.name === "QuoteMark") markLine(shape, node, 0, quotes[quote++]);
      // The k-th item around this line is the chain's k-th item.
      if (node.name === "ListMark") markLine(shape, node, 0, items[itemStarts.indexOf(node.node.parent!.from)]);
    },
  });
  readLine(line, shape, 0);
}

/** A mark's place on its line, in columns. */
interface Span {
  from: number;
  to: number;
}

/** Peel the prefix of each container off the line, outermost first. */
function readLine(line: Line, shape: Shape, index: number): ModelLine {
  const containers = shape.containers[index];
  const columns = expandPrefix(line, shape, index);
  const marks = new Set<Item>();
  let at = 0;
  let written = 0;
  let width = 0;
  for (const container of containers) {
    const mark = columns.marks.get(container);
    const next = container.kind === "quote" ? quotePrefixEnd(columns.text, mark) : itemPrefixEnd(columns.text, at, container, mark, marks);
    if (next === null) break;
    width = container.kind === "item" && !mark ? width + itemWidth(container) : next;
    at = next;
    written += 1;
  }
  const isFenced = shape.leaves[index] === "FencedCode";
  const text = textFrom(line.text, at, isFenced);
  const read: ModelLine = {
    containers,
    marks,
    text,
    written,
    continuesParagraph: shape.continuesParagraph[index],
    startsLeaf: shape.startsLeaf[index],
    endsLeaf: shape.endsLeaf[index],
    leaf: line.text.trim() === "" ? "blank" : shape.leaves[index],
    spacesInCode: text === "" && /Code/.test(shape.leaves[index]) ? textFrom(line.text, width, isFenced) : "",
    origin: index,
    source: line.text,
    read: null,
    spelled: null,
  };
  // An empty line's spaces may be more than its prefix: they stay its own.
  const prefix = read.text === "" ? null : sourceUpTo(line.text, at);
  return { ...read, read: signature(read), spelled: prefix === null ? null : { prefix, shape: prefixSignature(read) } };
}

const TAB_STOP = 4;

/**
 * The text of `source` from column `at`, where the containers' prefix
 * ends. Its first four columns are read by column, as a code's indent, so
 * their tabs are written as the spaces they span; past them the text is
 * the leaf's own, a code's tabs among it, and stays as written. In a fence
 * it is so from the first column.
 */
function textFrom(source: string, at: number, isFenced: boolean): string {
  let column = 0;
  let i = 0;
  let text = "";
  for (; i < source.length; i++) {
    const char = source[i];
    const next = char === "\t" ? column + TAB_STOP - (column % TAB_STOP) : column + 1;
    if (next <= at) {
      column = next;
      continue;
    }
    if (column >= at + (isFenced && column === at ? 0 : TAB_STOP) || (char !== " " && char !== "\t")) break;
    text += " ".repeat(next - Math.max(column, at));
    column = next;
  }
  return text + source.slice(i);
}

/** The start of `source` that covers its first `columns` columns, tabs
 *  expanded; null where a tab reaches past them. */
function sourceUpTo(source: string, columns: number): string | null {
  let column = 0;
  let i = 0;
  for (; i < source.length && column < columns; i++) column = source[i] === "\t" ? column + TAB_STOP - (column % TAB_STOP) : column + 1;
  return column === columns ? source.slice(0, i) : null;
}

/** The line with the tabs in front of its text written as the spaces they
 *  stand for, and its marks in columns of that text. A tab's columns can
 *  fall to two containers; in columns each takes its own. */
function expandPrefix(line: Line, shape: Shape, index: number): { text: string; marks: Map<Container, Span> } {
  const offsets = new Map<Container, Span>();
  let end = 0;
  for (const container of shape.containers[index]) {
    const mark = shape.marks.get(container)?.get(index);
    if (!mark) continue;
    const span = { from: mark.from - line.from, to: mark.to - line.from };
    offsets.set(container, span);
    end = Math.max(end, span.to);
  }
  while (end < line.text.length && (line.text[end] === " " || line.text[end] === "\t")) end++;
  const head = line.text.slice(0, end);
  if (!head.includes("\t")) return { text: line.text, marks: offsets };
  const column: number[] = [];
  let text = "";
  for (const char of head) {
    column.push(text.length);
    text += char === "\t" ? " ".repeat(TAB_STOP - (text.length % TAB_STOP)) : char;
  }
  column.push(text.length);
  const marks = new Map<Container, Span>();
  for (const [container, span] of offsets) marks.set(container, { from: column[span.from], to: column[span.to] });
  return { text: text + line.text.slice(end), marks };
}

/** Past a quote's `>` and the one space after it; null where the line does not write it. */
function quotePrefixEnd(text: string, mark: Span | undefined): number | null {
  if (!mark) return null;
  return text[mark.to] === " " ? mark.to + 1 : mark.to;
}

/** Past an item's prefix: its marker and padding on its first line, its
 *  width of spaces on the others. Null on a line that continues the item's
 *  paragraph without it. */
function itemPrefixEnd(text: string, at: number, item: Item, mark: Span | undefined, marks: Set<Item>): number | null {
  const rest = text.slice(at);
  if (mark) {
    const spaces = /^ */.exec(text.slice(mark.to))![0].length;
    const empty = text.slice(mark.to).trim() === "";
    item.indent = mark.from - at;
    item.marker = text.slice(mark.from, mark.to);
    // Past four spaces the text starts after one: the rest is the code's.
    item.padding = empty || spaces > 4 ? 1 : spaces;
    marks.add(item);
    return empty ? text.length : mark.to + item.padding;
  }
  if (rest.trim() === "") return text.length;
  const width = item.indent + item.marker.length + item.padding;
  return /^ */.exec(rest)![0].length >= width ? at + width : null;
}
