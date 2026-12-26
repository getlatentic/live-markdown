/**
 * What the GRAMMAR says a line is — resolved from the Lezer syntax tree, not
 * from regexes over the line's text (#61). Text lies where the tree doesn't:
 * `- item` inside a code fence isn't a list item, a nested `  - item` is one
 * even though its marker isn't at column 0, and `    - item` under a list is
 * a nested item while the same text at top level is indented code. Commands
 * that reshape a line consult this and edit the marker range the PARSER
 * identified.
 */

import { countColumn, type EditorState, type Line } from "@codemirror/state";
import { containerEnds } from "./containerColumns";
import { treeAt } from "./treeAt";

export interface LineListInfo {
  kind: "bullet" | "ordered";
  /** The item carries a task checkbox (`- [ ] …`). */
  task: boolean;
  /** Source range of the list marker (plus checkbox for tasks), INCLUDING the
   * single space that separates it from the content. */
  markFrom: number;
  markTo: number;
}

export interface HeadingMark {
  level: number;
  markFrom: number;
  markTo: number;
}

export interface LineStructure {
  /** Line belongs to a BLOCK code context (fenced or indented code, including
   * the fence lines themselves) — structure commands must not rewrite code.
   * Inline code inside a paragraph does not count: the line is still prose. */
  inCode: boolean;
  /** The code is fenced, the fence lines included. */
  inFence: boolean;
  /** ATX heading when the line is one, with its mark range (hashes +
   * following space). */
  heading: HeadingMark | null;
  list: LineListInfo | null;
  /** Outermost blockquote marker starting this line (`> `), when present. */
  quote: { markFrom: number; markTo: number } | null;
  /** Where this line's quote markers end, the space after the innermost
   * one included; null on a line with none. */
  quoteTo: number | null;
  /** Quote marks and heading hashes written after the line's list marker, as
   * in `- > a` or `- # a`: where the innermost one starts, and where they end
   * with its space. */
  marksAfterMarker: { innermost: number; to: number } | null;
  /** The heading written after the line's list marker, as in `- # a`. The
   * line is an item first, so `heading` is null on it. */
  headingInItem: HeadingMark | null;
  /** Where this line's own content starts — after indentation and any
   * blockquote markers. A fresh line-type marker belongs here, so indented
   * and quoted lines keep their prefix. */
  contentFrom: number;
}

const HEADING = /^ATXHeading(\d)$/;
const TAB = 4;

/** The slice of Lezer's SyntaxNode these lookups touch. */
type NodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: NodeLike | null;
  getChild(type: string): NodeLike | null;
};

/** Extend a mark's end over the single following space, when present. */
function withMarkerSpace(state: EditorState, to: number, lineTo: number): number {
  const next = state.sliceDoc(to, to + 1);
  return to < lineTo && (next === " " || next === "\t") ? to + 1 : to;
}

function firstNonWhitespace(state: EditorState, from: number, to: number): number {
  const text = state.sliceDoc(from, to);
  return from + (text.length - text.trimStart().length);
}

export function lineStructure(state: EditorState, line: Line): LineStructure {
  const result: LineStructure = {
    inCode: false,
    inFence: false,
    heading: null,
    list: null,
    quote: null,
    quoteTo: null,
    marksAfterMarker: null,
    headingInItem: null,
    contentFrom: firstNonWhitespace(state, line.from, line.to),
  };

  const tree = treeAt(state, result.contentFrom);
  // Resolve at the first content character. Blockquote markers are container
  // prefixes, not content — step past each one (`> > - x` → resolve at `-`)
  // so the line's own structure is an ancestor of the resolve point.
  let node = tree.resolveInner(result.contentFrom, 1) as unknown as NodeLike;
  while (node.name === "QuoteMark" && node.from >= line.from) {
    result.quote ??= {
      markFrom: node.from,
      markTo: withMarkerSpace(state, node.to, line.to),
    };
    result.quoteTo = withMarkerSpace(state, node.to, line.to);
    result.contentFrom = firstNonWhitespace(state, node.to, line.to);
    node = tree.resolveInner(result.contentFrom, 1) as unknown as NodeLike;
  }

  // Every structural fact about the resolve point is one of its ancestors.
  for (let cur: NodeLike | null = pastMarks(state, tree, node, line); cur; cur = cur.parent) {
    const name = cur.name;
    if (name === "FencedCode" || name === "CodeBlock") {
      result.inCode = true;
      result.inFence ||= name === "FencedCode";
      continue;
    }
    const heading = HEADING.exec(name);
    if (heading && cur.from >= line.from && cur.from <= result.contentFrom) {
      const mark = cur.getChild("HeaderMark");
      if (mark) {
        result.heading = {
          level: Number(heading[1]),
          markFrom: mark.from,
          markTo: withMarkerSpace(state, mark.to, line.to),
        };
      }
      continue;
    }
    // The innermost ListItem STARTING on this line owns the line's marker; an
    // item merely continuing here (wrapped paragraph) contributes nothing.
    if (name === "ListItem" && !result.list && cur.from >= line.from && cur.from <= line.to) {
      const mark = cur.getChild("ListMark");
      if (!mark || mark.from > line.to) continue;
      const taskMark = cur.getChild("Task")?.getChild("TaskMarker") ?? null;
      result.list = {
        kind: cur.parent?.name === "OrderedList" ? "ordered" : "bullet",
        task: Boolean(taskMark),
        markFrom: mark.from,
        markTo: withMarkerSpace(state, (taskMark ?? mark).to, line.to),
      };
    }
  }
  if (result.list) Object.assign(result, marksFrom(state, result.list.markTo, line));
  return result;
}

/** Whether the code block `node` has its closing fence. */
export const isClosedFence = (node: FenceNode): boolean => node.getChildren("CodeMark").length > 1;

export interface FenceNode {
  getChildren(type: string): readonly unknown[];
}

/** Whether `line` is an empty one under a code block with no closing fence,
 *  which goes on in it: the parser ends the block at its last line of text. */
export function inOpenFence(state: EditorState, line: Line): boolean {
  if (line.text.replace(/[ \t>]/g, "") !== "") return false;
  let above = line;
  while (above.number > 1 && above.text.replace(/[ \t>]/g, "") === "") above = state.doc.line(above.number - 1);
  for (let node = treeAt(state, above.to).resolveInner(above.to, -1) as unknown as NodeLike | null; node; node = node.parent) {
    if (node.name === "FencedCode") return !isClosedFence(node as unknown as FenceNode);
  }
  return false;
}

const LINE_MARKS = new Set(["ListMark", "TaskMarker", "QuoteMark"]);

/** The last of the list, task and quote marks that start the line, one
 *  after another, so the innermost item starting on the line is an
 *  ancestor: in `- > - a`, the inner item's. What follows the marks, text,
 *  code or a fence, is not entered. */
function pastMarks(state: EditorState, tree: ReturnType<typeof treeAt>, node: NodeLike, line: Line): NodeLike {
  let last = node;
  while (LINE_MARKS.has(last.name)) {
    const next = tree.resolveInner(firstNonWhitespace(state, last.to, line.to), 1) as unknown as NodeLike;
    if (!LINE_MARKS.has(next.name) || next.from <= last.from || next.to > line.to) break;
    last = next;
  }
  return last;
}

/** The quote marks starting at `from`, spaces between them allowed, and the
 *  heading hashes after them. */
function marksFrom(state: EditorState, from: number, line: Line): Pick<LineStructure, "marksAfterMarker" | "headingInItem"> {
  const tree = treeAt(state, from);
  let marksAfterMarker: LineStructure["marksAfterMarker"] = null;
  for (let pos = from; ; ) {
    while (pos < line.to && /[ \t]/.test(state.sliceDoc(pos, pos + 1))) pos += 1;
    const node = tree.resolve(pos, 1);
    const level = node.name === "HeaderMark" ? HEADING.exec(node.parent?.name ?? "")?.[1] : undefined;
    if (node.from !== pos || (node.name !== "QuoteMark" && !level)) return { marksAfterMarker, headingInItem: null };
    pos = withMarkerSpace(state, node.to, line.to);
    marksAfterMarker = { innermost: node.from, to: pos };
    if (level) return { marksAfterMarker, headingInItem: { level: Number(level), markFrom: node.from, markTo: pos } };
  }
}

/**
 * Where a line's leading **block** prefix ends: the list marker (with its
 * checkbox, and the quote and heading marks after it), the ATX heading marker
 * or the blockquote markers that start it, with the indentation in front of
 * them. Everything after is **inline**
 * content (which may begin with hidden inline markers like `**`). Used to
 * line-join without eating inline markers: backspacing at the visible start of
 * `- **B**` deletes the newline + `- ` but keeps `**B**`.
 *
 * The prefix is what the parser says starts the line, not what looks like a
 * marker: `2. foo` continuing a paragraph is paragraph text, and `- b` in an
 * indented code block is code, past the quote marks of a quote it is in. A
 * line with no marker keeps its spaces.
 */
export function blockPrefixEnd(state: EditorState, line: Line, structure = lineStructure(state, line)): number {
  if (structure.inCode) return codePrefixEnd(state, line);
  if (structure.marksAfterMarker) return structure.marksAfterMarker.to;
  const marker = structure.list?.markTo ?? structure.heading?.markTo;
  if (marker !== undefined) return marker;
  return structure.quoteTo ?? line.from;
}

/** Where the whole run of markers that starts a line ends, however they
 *  nest (`- # `, `> - `), with the last one's separator space. A caret arriving
 *  at the line lands here; `blockPrefixEnd` stops at the first item marker. */
export function nestedMarkersEnd(state: EditorState, line: Line, structure = lineStructure(state, line)): number {
  let end = blockPrefixEnd(state, line, structure);
  if (structure.inCode) return end;
  const tree = treeAt(state, line.to);
  for (let at = firstNonWhitespace(state, line.from, line.to); at < line.to; ) {
    const mark = blockMarkAt(tree, at);
    if (!mark) break;
    end = Math.max(end, withMarkerSpace(state, mark.to, line.to));
    at = firstNonWhitespace(state, mark.to, line.to);
  }
  return end;
}

/** The block marker that starts at `pos`: a quote's `>`, a list item's
 *  marker, its checkbox or an ATX heading's opening hashes. */
function blockMarkAt(tree: ReturnType<typeof treeAt>, pos: number): NodeLike | null {
  const node = tree.resolveInner(pos, 1) as unknown as NodeLike;
  if (node.from !== pos) return null;
  if (LINE_MARKS.has(node.name)) return node;
  const opens = node.name === "HeaderMark" && node.parent?.from === pos && HEADING.test(node.parent.name);
  return opens ? node : null;
}

/** Where Enter at `pos` splits `line`: in front of the hashes of a heading in
 *  an item when the caret stands at the heading's text (`- # ‸Head`), so the
 *  heading moves down whole; else at `pos`. */
export function splitPoint(state: EditorState, line: Line, { headingInItem }: LineStructure, pos: number): number {
  if (!headingInItem || pos <= headingInItem.markFrom || state.sliceDoc(headingInItem.markTo, pos).trim() !== "") return pos;
  return state.sliceDoc(headingInItem.markTo, line.to).trim() === "" ? pos : headingInItem.markFrom;
}

/** Where the text after `pos` in a heading ends: before its closing hashes,
 *  which are a marker of the heading and not of its text; at `pos` where that
 *  is among them. */
export function headingTextEnd(state: EditorState, line: Line, pos: number): number {
  const closing = /[ \t]+#+[ \t]*$/.exec(line.text);
  const end = closing ? line.from + closing.index : line.to;
  return closing && treeAt(state, line.to).resolveInner(end + /^[ \t]+/.exec(closing[0])![0].length, 1).name === "HeaderMark" ? Math.max(end, pos) : line.to;
}

/** The column a code line's container content starts at: for a fenced
 *  block the fence's column, for an indented one where the content of the
 *  quotes and items around it does. Zero on a line in no code block. */
export function codeContainerColumn(state: EditorState, line: Line): number {
  // The start of an indented block's first line, in a list item or a
  // quote, is before the block: its end is in it.
  let code: NodeLike | null = treeAt(state, line.to).resolve(line.to, -1) as unknown as NodeLike;
  while (code && code.name !== "FencedCode" && code.name !== "CodeBlock") code = code.parent;
  if (!code) return 0;
  const open = state.doc.lineAt(code.from);
  // A fence's own indent is part of its opening line, not code's prefix.
  if (code.name === "FencedCode" && open.number === line.number) return 0;
  if (code.name === "CodeBlock") return containerEnds(state, code)(line).column;
  return countColumn(open.text, TAB, code.from - open.from);
}

/** Where a code line's container prefix ends: its quote marks and the
 *  indent up to the column its container's content starts at. In a fenced
 *  block that is the fence's column. An indented block's own four columns
 *  are its code, as they are outside a container. */
function codePrefixEnd(state: EditorState, line: Line): number {
  const tree = treeAt(state, line.from);
  const codeColumn = codeContainerColumn(state, line);
  let pos = line.from;
  for (let column = 0; pos < line.to && column < codeColumn; pos += 1) {
    const char = line.text[pos - line.from];
    if (char === "\t") column += TAB - (column % TAB);
    else if (char === " " || (char === ">" && tree.resolve(pos, 1).name === "QuoteMark")) column += 1;
    else break;
    if (column > codeColumn) break;
  }
  return pos;
}

/** Past the line's quote marks, each `>` with at most one space after it: a
 *  further space is the text's own. The parser has said the line is quoted,
 *  so the marks are the line's leading `>`s. */
export function afterQuoteMarks(line: Line): number {
  return line.from + (/^(?:[ \t]*> ?)+/.exec(line.text)?.[0].length ?? 0);
}

/** Text GitHub reads as a paragraph: a task's text and a link reference
 *  definition are one too. */
export const PARAGRAPHS: ReadonlySet<string> = new Set(["Paragraph", "Task", "LinkReference"]);

/** The paragraph that ends on the line above `line`, if one does. */
export function paragraphAbove(state: EditorState, line: Line): NodeLike | null {
  if (line.number === 1) return null;
  const above = state.doc.line(line.number - 1);
  let node: NodeLike | null = treeAt(state, above.to).resolveInner(above.to, -1) as unknown as NodeLike;
  while (node && !PARAGRAPHS.has(node.name)) node = node.parent;
  return node;
}

/** The block a paragraph ending on the line above `line` stands in: the
 *  document, a quote or a list item. Null when no paragraph ends there. */
export function paragraphContainerAbove(state: EditorState, line: Line): { name: string; from: number; to: number } | null {
  return paragraphAbove(state, line)?.parent ?? null;
}
