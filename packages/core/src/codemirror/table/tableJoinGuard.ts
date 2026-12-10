/**
 * Table walls for deletion. A line joined onto a table's last row, or onto
 * an empty line under it, reads as more of that row. A table's header
 * joined onto a line of text is no longer a table, and neither is a table
 * that closing an empty line puts under text in another container, which
 * takes the header in as a lazy line. Backspace and Delete ask these
 * before joining two lines.
 */

import type { EditorState, Line } from "@codemirror/state";

import { blockPrefixEnd } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { tableField } from "./tableField";

type Range = { from: number; to: number };

/** The drawn table on `line` that `test` accepts. */
function drawnTable(state: EditorState, line: Line, test: (from: number, to: number) => boolean): Range | null {
  let found: Range | null = null;
  state.field(tableField, false)?.between(line.from, line.to, (from, to) => {
    if (test(from, to)) {
      found = { from, to };
      return false;
    }
  });
  return found;
}

/** The line holds text past its quote marks and indent. */
export const hasText = (state: EditorState, line: Line): boolean => state.sliceDoc(blockPrefixEnd(state, line), line.to).trim() !== "";

/** How many quote marks open the line. */
const quoteDepth = (text: string): number => (/^[ \t>]*/.exec(text)![0].match(/>/g) ?? []).length;

/** The drawn table whose last row is `line`. */
export function tableEndingOn(state: EditorState, line: Line): Range | null {
  return drawnTable(state, line, (_from, to) => to === line.to);
}

/** Where the line's text starts: past its quote marks, list marker and
 *  indent. */
function textFrom(state: EditorState, line: Line): number {
  const prefixEnd = blockPrefixEnd(state, line);
  return prefixEnd + /^[ \t]*/.exec(state.sliceDoc(prefixEnd, line.to))![0].length;
}

/** The drawn table whose header is `line`. */
export function tableStartingOn(state: EditorState, line: Line): Range | null {
  const from = textFrom(state, line);
  return drawnTable(state, line, (start) => start === from);
}

/** The table text joined onto `line` would stand directly under: one
 *  ending on it, or on the line above it when it is empty, past the quote
 *  marks of the table's own quote. */
export function tableUnder(state: EditorState, line: Line): Range | null {
  const own = tableEndingOn(state, line);
  if (own || line.number === 1 || hasText(state, line)) return own;
  const above = state.doc.line(line.number - 1);
  return quoteDepth(above.text) === quoteDepth(line.text) ? tableEndingOn(state, above) : null;
}

/** Joining `lower` onto `upper` would merge a table's header with text. */
export const joinsHeader = (state: EditorState, upper: Line, lower: Line): boolean =>
  tableStartingOn(state, lower) !== null && hasText(state, upper);

/** The caret at `pos` stands in front of a drawn table: at its source's
 *  start, or among the indent and marks of the line it starts on. */
export function startsTable(state: EditorState, pos: number): boolean {
  const table = tableStartingOn(state, state.doc.lineAt(pos));
  return table !== null && pos <= table.from;
}

type TreeNode = { readonly name: string; readonly from: number; readonly to: number; readonly parent: TreeNode | null };

const CONTAINERS = new Set(["Document", "Blockquote", "ListItem"]);
/** Blocks a table header may stand right under and stay a table. */
const BEFORE_A_TABLE = /^(Paragraph|ATXHeading\d|SetextHeading\d)$/;
/** Blocks that stand as one more row when brought under a table. */
const ROW_TEXT = /^(Paragraph|LinkReference)$/;

/** The Markdown block at `pos`, and the quote, list item or document it
 *  is in. `resolve` keeps out of the HTML parsed inside inline tags, whose
 *  tree has a `Document` of its own. */
function blockAt(state: EditorState, pos: number): { block: TreeNode | null; container: TreeNode | null } {
  let block: TreeNode | null = null;
  for (let node: TreeNode | null = treeAt(state, pos).resolve(pos, 1); node; node = node.parent) {
    if (CONTAINERS.has(node.name)) return { block, container: node };
    block = node;
  }
  return { block, container: null };
}

/** The block `line`'s text is in, when it stands in `table`'s container. */
function blockBesideTable(state: EditorState, line: Line, table: Range): TreeNode | null {
  const text = blockAt(state, textFrom(state, line));
  const own = blockAt(state, table.from).container;
  const same = !!text.container && !!own && text.container.name === own.name && text.container.from === own.from && text.container.to === own.to;
  return same ? text.block : null;
}

/** Closing the empty lines between `upper` and `table` would put its
 *  header under text that takes it in: anything but a paragraph or a
 *  heading in the table's own container. */
export function closingGapBreaksTable(state: EditorState, upper: Line, table: Range): boolean {
  return hasText(state, upper) && !BEFORE_A_TABLE.test(blockBesideTable(state, upper, table)?.name ?? "");
}

/** `line`, moved whole to stand right under `table`, reads as one more
 *  row: text in the table's container that cannot interrupt a paragraph,
 *  which is paragraph text or a link reference definition. A rule, a
 *  heading, a list, a quote or an HTML block there is a block of its own. */
export function readsAsRow(state: EditorState, line: Line, table: Range): boolean {
  return ROW_TEXT.test(blockBesideTable(state, line, table)?.name ?? "");
}

/** `line`'s text, joined onto the empty line under a table, reads as one
 *  more row. The empty line keeps its quote marks or indent, so the text
 *  lands in the table's container. Without its marker, `prefixGoes`, it is
 *  paragraph text; a line with no marker keeps its own kind of block. */
export function joinedReadsAsRow(state: EditorState, line: Line, prefixGoes: boolean): boolean {
  if (blockPrefixEnd(state, line) > line.from) return prefixGoes;
  return ROW_TEXT.test(blockAt(state, textFrom(state, line)).block?.name ?? "");
}

/** Text before `from` on its line, past the line's block prefix. */
function keepsText(state: EditorState, line: Line, from: number): boolean {
  return state.sliceDoc(Math.min(textFrom(state, line), from), from).trim() !== "";
}

/**
 * Deleting `from`–`to` across lines would join text onto a table's last
 * row, stand it under the table as a row, or bring text, or a block that
 * takes it in, up to a header.
 */
export function selectionBreaksTable(state: EditorState, from: number, to: number): boolean {
  const upper = state.doc.lineAt(from);
  const lower = state.doc.lineAt(to);
  if (upper.number === lower.number) return false;
  const bringsText = state.sliceDoc(to, lower.to).trim() !== "";
  const under = tableUnder(state, upper);
  if (under && bringsText) {
    if (tableEndingOn(state, upper)) return from >= under.to;
    if (joinedReadsAsRow(state, lower, to > lower.from)) return true;
  }
  const header = tableStartingOn(state, lower);
  if (header && to <= header.from) {
    if (keepsText(state, upper, from)) return true;
    return upper.number > 1 && closingGapBreaksTable(state, state.doc.line(upper.number - 1), header);
  }
  const below = !bringsText && lower.number < state.doc.lines ? tableStartingOn(state, state.doc.line(lower.number + 1)) : null;
  return below !== null && keepsText(state, upper, from) && closingGapBreaksTable(state, upper, below);
}
