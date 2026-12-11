/**
 * Read the block a line stands in as a region of the model: the top-level
 * quote or list around it, line by line. The syntax tree says which
 * containers each line is in (spec I3); the text says how each line spells
 * their prefixes.
 */

import type { EditorState, Line } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { type Container, type Item, type List, type ModelLine, type Quote, type Region, signature } from "./model";

const CONTAINERS: ReadonlySet<string> = new Set(["Blockquote", "BulletList", "OrderedList", "ListItem"]);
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
}

/** The region of the top-level quote or list the line stands in, or null
 *  when it stands in none. */
export function readRegion(state: EditorState, lineNumber: number): Region | null {
  return topBlock(state, state.doc.line(lineNumber)) ? readSpan(state, lineNumber, lineNumber) : null;
}

/** The region from the line `first` to the line `last`, widened to whole
 *  top-level blocks and to the blocks beside them with no empty line
 *  between: an edit can change how those read, as a paragraph takes in
 *  the lines after it. A line outside every quote and list stands in no
 *  container. */
export function readSpan(state: EditorState, first: number, last: number): Region {
  const { from, to } = widened(state, first, last);
  const firstLine = state.doc.lineAt(from).number;
  const count = state.doc.lineAt(to).number - firstLine + 1;
  const shape = readShape(state, { from, to }, firstLine, count);
  const lines: ModelLine[] = [];
  for (let i = 0; i < count; i++) lines.push(readLine(state.doc.line(firstLine + i), shape, i));
  return { firstLine, count, lines };
}

function widened(state: EditorState, first: number, last: number): { from: number; to: number } {
  const blockOf = (number: number) => {
    const line = state.doc.line(number);
    return topNode(state, line) ?? line;
  };
  let from = blockOf(first).from;
  let to = blockOf(last).to;
  for (let above = state.doc.lineAt(from).number - 1; above >= 1 && state.doc.line(above).text.trim() !== ""; above = state.doc.lineAt(from).number - 1) {
    from = Math.min(from, blockOf(above).from);
  }
  for (let below = state.doc.lineAt(to).number + 1; below <= state.doc.lines && state.doc.line(below).text.trim() !== ""; below = state.doc.lineAt(to).number + 1) {
    to = Math.max(to, blockOf(below).to);
  }
  return { from, to };
}

type Node = { name: string; from: number; to: number; parent: Node | null };

/** The top-level block the line's first character is in; null on a line
 *  between blocks. */
function topNode(state: EditorState, line: Line): Node | null {
  const first = line.from + (/^\s*/.exec(line.text)?.[0].length ?? 0);
  let node = treeAt(state, line.to).resolveInner(first, 1) as unknown as Node | null;
  while (node?.parent && node.parent.name !== "Document") node = node.parent;
  return node?.parent ? node : null;
}

function topBlock(state: EditorState, line: Line): Node | null {
  const node = topNode(state, line);
  return node && CONTAINERS.has(node.name) ? node : null;
}

function readShape(state: EditorState, top: { from: number; to: number }, firstLine: number, count: number): Shape {
  const shape: Shape = {
    containers: Array.from({ length: count }, () => []),
    leaves: new Array<string>(count).fill("blank"),
    marks: new Map(),
    continuesParagraph: new Array<boolean>(count).fill(false),
  };
  const lineOf = (pos: number) => state.doc.lineAt(pos).number - firstLine;
  const open: Container[] = [];
  const lists: List[] = [];
  const stack: (Container | List | null)[] = [];
  treeAt(state, top.to).iterate({
    from: top.from,
    to: top.to,
    enter: (node) => {
      if (node.from < top.from || node.to > top.to) {
        stack.push(null);
        return;
      }
      let made: Container | List | null = null;
      if (node.name === "Blockquote") made = { kind: "quote" } satisfies Quote;
      else if (node.name === "BulletList" || node.name === "OrderedList") lists.push((made = { ordered: node.name === "OrderedList", items: [] }));
      else if (node.name === "ListItem") {
        const list = lists[lists.length - 1];
        made = { kind: "item", list, indent: 0, marker: "", padding: 1, markAt: null } satisfies Item;
        list.items.push(made);
      } else if (node.name === "QuoteMark" || node.name === "ListMark") {
        // A `>` on a further line of a quote is a child of the innermost
        // block there: the k-th `>` on a line is the line's k-th quote's.
        const line = lineOf(node.from);
        const owner = node.name === "ListMark" ? open[open.length - 1] : shape.containers[line].filter((container) => container.kind === "quote")[quotesMarked(shape, line)];
        if (owner) markOn(shape, owner, line, node);
        if (owner?.kind === "item" && owner.markAt === null) owner.markAt = node.from;
      } else if (BLOCK_PARENTS.has(node.node.parent?.name ?? "")) {
        const leaf = PARAGRAPHS.has(node.name) ? "Paragraph" : node.name;
        for (let i = lineOf(node.from); i <= lineOf(node.to); i++) shape.leaves[i] = leaf;
        if (leaf === "Paragraph") for (let i = lineOf(node.from) + 1; i <= lineOf(node.to); i++) shape.continuesParagraph[i] = true;
      }
      stack.push(made);
      if (made && "kind" in made) {
        open.push(made);
        for (let i = lineOf(node.from); i <= lineOf(node.to); i++) shape.containers[i].push(made);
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

function quotesMarked(shape: Shape, line: number): number {
  let count = 0;
  for (const [container, at] of shape.marks) if (container.kind === "quote" && at.has(line)) count++;
  return count;
}

function markOn(shape: Shape, owner: Container, line: number, node: { from: number; to: number }): void {
  if (!shape.marks.has(owner)) shape.marks.set(owner, new Map());
  const at = shape.marks.get(owner)!;
  if (!at.has(line)) at.set(line, { from: node.from, to: node.to });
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
  for (const container of containers) {
    const mark = columns.marks.get(container);
    const next = container.kind === "quote" ? quotePrefixEnd(columns.text, mark) : itemPrefixEnd(columns.text, at, container, mark, marks);
    if (next === null) break;
    at = next;
    written += 1;
  }
  const read: ModelLine = {
    containers,
    marks,
    text: columns.text.slice(at),
    written,
    continuesParagraph: shape.continuesParagraph[index],
    leaf: line.text.trim() === "" ? "blank" : shape.leaves[index],
    origin: index,
    source: line.text,
    read: null,
  };
  return { ...read, read: signature(read) };
}

const TAB_STOP = 4;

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
