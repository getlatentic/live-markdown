/**
 * Where a copy of several lines starts. The lines under the first are written
 * against its markers and indent, which are hidden: where the copy leaves them
 * out, no paste can tell an item in the first from one beside it. They travel
 * on the clipboard beside the text, which stays as it was for every other app.
 */

import { type ChangeSet, type EditorState, Text, type TransactionSpec } from "@codemirror/state";

import { inText, spansTouching } from "../core/inlineSpan";
import { type FenceNode, inOpenFence, isClosedFence, lineStructure, nestedMarkersEnd } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { markersHidden } from "../core/markersHidden";
import { withoutMargins } from "../structure/copiedMargin";
import { inContainer } from "../structure/pasteLines";
import { readSpan } from "../structure/read";
import { settle } from "../structure/settle";
import { inGrowingWindow } from "../structure/window";

/** The clipboard's type for where a copy starts. */
export const COPIED_FROM = "application/x-live-markdown-from";

/** The user event of a paste that goes in as it is written. */
export const IN_PLACE = "input.paste.inplace";

/** The event of what was cut going back where it was: the note is as it was
 *  before the cut, and no rule changes that. */
export const PUT_BACK = `${IN_PLACE}.back`;

/** The user event of a paste known to be markdown, whose markers are no text. */
export const AS_MARKDOWN = "input.paste.markdown";

/** A copy from the start of a line, which holds the line's markers. */
export const LINE = "line";
/** A `LINE` copy of indented code, whose signs are no markers. */
export const LINE_OF_CODE = "line of code";
/** A copy of one line, or a part of it, with its marker or indent. */
export const MARKED = "marked";
/** In front of the markers and indent a copy leaves out: one from the start of
 *  a line's text, from inside it, and from indented code. */
export const TEXT = "text:";
const INSIDE = "inside:";
export const CODE = "code:";
const LEFT_OUT = /^(?:text|inside|code):/;

/** Where the markers and indent in front of the text of `pos`'s line end. */
function prefixEnd(state: EditorState, pos: number): number {
  const line = state.doc.lineAt(pos);
  const spaces = /^[ \t>]*/.exec(line.text)![0].length;
  return Math.max(line.from + spaces, nestedMarkersEnd(state, line));
}

interface CodeNode extends FenceNode {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: CodeNode | null;
}

/** The code block the line of `pos` is in. */
function codeAround(state: EditorState, pos: number): CodeNode | null {
  const { inCode: isCode, contentFrom } = lineStructure(state, state.doc.lineAt(pos));
  if (!isCode) return null;
  for (let node = treeAt(state, contentFrom).resolveInner(contentFrom, 1) as CodeNode | null; node; node = node.parent) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") return node;
  }
  return null;
}

/** Whether `pos` is in a code block, and not in front of all of it or behind
 *  its closing fence. */
export function inCode(state: EditorState, pos: number): boolean {
  const code = codeAround(state, pos);
  if (inOpenFence(state, state.doc.lineAt(pos))) return true;
  return code !== null && pos > code.from && !(pos >= code.to && isClosedFence(code));
}

/** Where the copy of `pos`–`to` starts, for the clipboard; null in a marker
 *  and in code, and for one line without its marker. */
export function copiedFrom(state: EditorState, pos: number, to: number): string | null {
  const isIndentedCode = codeAround(state, pos)?.name === "CodeBlock";
  if (!markersHidden(state) || (!isIndentedCode && inCode(state, pos))) return null;
  const line = state.doc.lineAt(pos);
  const { from } = line;
  const end = prefixEnd(state, pos);
  if (to <= line.to) {
    const { quote, list, heading } = lineStructure(state, line);
    return pos === from && to > end && quote === null && (list !== null || heading !== null || end > from) ? MARKED : null;
  }
  if (pos === from) return isIndentedCode ? LINE_OF_CODE : LINE;
  if (pos < end) return null;
  const kind = isIndentedCode ? CODE : pos === end ? TEXT : INSIDE;
  return kind + state.sliceDoc(from, end);
}

/** A prefix with its numbers and boxes made alike: lines written against one
 *  read the same under the other. */
const shapeOf = (prefix: string): string => prefix.replace(/\d/g, "0").replace(/\[[xX]\]/, "[ ]");

const PREFIX = /^(?:[ \t>]|[-*+][ \t]|\d{1,9}[.)][ \t]|\[[ xX]\][ \t]|#{1,6}[ \t])*/;
const ITEM = /^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]/;

/** Whether `text` is empty lines of a quote and no more. */
const isEmptyInQuote = (text: string): boolean => text.includes(">") && /^[\s>]*$/.test(text);

interface Place {
  from: number;
  to: number;
  /** The markers the text needs in front. */
  prefix?: string;
}

/** What the paste of a copy that starts at `from` replaces where it goes in as
 *  it is written: the selection, and the markers the copy brings its own of.
 *  Null where the lines would stand behind other markers than they did. */
function placeOf(state: EditorState, text: string, from: string): Place | null {
  const { main } = state.selection;
  const line = state.doc.lineAt(main.from);
  const end = prefixEnd(state, main.from);
  if (LEFT_OUT.test(from)) {
    const prefix = from.replace(LEFT_OUT, "");
    const same = shapeOf(state.sliceDoc(line.from, Math.min(end, main.from))) === shapeOf(prefix);
    const atText = main.from - line.from === prefix.length;
    if (!same || (main.from < end && !atText)) return null;
    const rest = state.sliceDoc(main.to, line.to);
    // A cut up to the next item, or the next line of a quote, leaves its
    // markers behind the first one's.
    const isCut = ITEM.test(rest) || (prefix.includes(">") && rest.startsWith(">"));
    if (!main.empty || !text.endsWith("\n") || prefix.trim() === "" || isCut) return main;
    // A line's text and its line break go above the line, which keeps its
    // markers. An indent there is what a cut left of the next line.
    if (atText && from.startsWith(TEXT) && text.trim() !== "" && /^ ?\S/.test(rest)) return { from: line.from, to: line.from, prefix };
    return /^\S/.test(rest) && !/^(?:>|#{1,6}[ \t])/.test(rest) ? null : main;
  }
  if (from !== LINE) return null;
  const sameMarkers = shapeOf(PREFIX.exec(text)![0]) === shapeOf(state.sliceDoc(line.from, end));
  if (!main.empty) return main.from === line.from && sameMarkers ? main : null;
  if (line.text === "") return main;
  if (main.from > end) return null;
  // The marks of an empty line in a quote would show outside it.
  if (isEmptyInQuote(text) && PREFIX.exec(text)![0].trim() !== state.sliceDoc(line.from, end).trim()) return null;
  // Whole lines go above the caret's line, which keeps its markers.
  if (text.endsWith("\n")) return line.to > end ? { from: line.from, to: line.from } : null;
  return sameMarkers || end === line.from ? { from: line.from, to: main.from } : null;
}

/** The paste of `text`, copied from `from`, as it is written; null where its
 *  lines would not read there as they did. What it writes was an item or a
 *  quote where it was copied, so none of it is escaped. */
export function pasteInPlace(state: EditorState, text: string, from: string): TransactionSpec | null {
  const { main, ranges } = state.selection;
  if (ranges.length > 1) return null;
  const endsInCode = inCode(state, main.to) && !/\n(?: {4}|\t).*$/.test(text);
  if (!from.startsWith(CODE) && (inCode(state, main.from) || endsInCode)) return null;
  // Text right behind a closing fence would open the block again.
  if (codeAround(state, main.from)?.name === "FencedCode" && main.from > state.doc.lineAt(main.from).from && main.empty && !text.startsWith("\n")) return null;
  const place = placeOf(state, text, from);
  if (!place || (main.empty && (cutsStyle(state, place.from) || meetsMarker(state, place.to, text)))) return null;
  const inserted = state.changes({ from: place.from, to: place.to, insert: Text.of(((place.prefix ?? "") + text).split("\n")) });
  const own = { first: state.doc.lineAt(place.from).number, last: state.doc.lineAt(Math.max(place.to, main.to)).number };
  // Between the markers a cut joined, the paste parts them again.
  const partsMarkers = main.empty && main.from > state.doc.lineAt(main.from).from && main.from < prefixEnd(state, main.from) && text.endsWith("\n");
  const settled = partsMarkers ? null : inGrowingWindow(state, own, (window) => settle(state, inserted, own, window, { addsCode: true, escapes: false, keepsCounted: true }));
  const changes = settled?.changes ?? inserted;
  if (!from.startsWith(CODE) && !(startsAsCopied(state, changes, text, own.first) && keepsItem(state, changes, own.last + 1))) return null;
  // The caret stays in front of the text it was in front of.
  const caret = inserted.mapPos(main.to, 1);
  return { changes, selection: { anchor: settled ? settled.then.mapPos(caret, -1) : caret } };
}

/** Whether a paste at `pos` would stand in the middle of a style. */
const cutsStyle = (state: EditorState, pos: number): boolean => markersHidden(state) && spansTouching(state, pos).some((span) => inText(span, pos));

/** Whether the marker `text` ends in would run into one at `pos`. */
const meetsMarker = (state: EditorState, pos: number, text: string): boolean => /[*_~`]$/.test(text) && /[*_~`]/.test(state.sliceDoc(pos, pos + 1));

/** Whether an item on line `number` is one after `changes`: an empty one can
 *  not stand under a line of text. */
function keepsItem(state: EditorState, changes: ChangeSet, number: number): boolean {
  if (number > state.doc.lines || !lineStructure(state, state.doc.line(number)).list) return true;
  const after = state.update({ changes, filter: false }).state;
  return lineStructure(after, after.doc.lineAt(changes.mapPos(state.doc.line(number).to, 1))).list !== null;
}

/** The start of a line that is a fence, however far it is indented. */
const FENCE = /^[ \t]*(?:`{3}|~{3})/;

/** Whether the first of the pasted lines to hold its own markers reads as an
 *  item where it is written as one, and a fence or a quote they start with as
 *  one. */
function startsAsCopied(state: EditorState, changes: ChangeSet, text: string, first: number): boolean {
  const lines = text.split("\n");
  const read = (i: number) => readSpan(state.update({ changes }).state, first + i, first + i).lines[0];
  const start = lines.findIndex((line) => line.trim() !== "");
  if (start >= 0 && FENCE.test(lines[start]) && read(start).leaf !== "FencedCode") return false;
  if (start >= 0 && /^[ \t]*>/.test(lines[start]) && !read(start).containers.some(({ kind }) => kind === "quote")) return false;
  const at = lines.findIndex((line, i) => line.trim() !== "" && (i > 0 || ITEM.test(line)));
  if (at < 0 || !ITEM.test(lines[at])) return true;
  return read(at).marks.size > 0;
}

/** The one whole line of a copy, where it goes inside the text of another:
 *  without its margin, and the line break a triple click takes along.
 *  Null for any other copy or place, and for a quote, which stays a block. */
export function lineInText(state: EditorState, text: string, from: string): string | null {
  const { main } = state.selection;
  const isInText = main.from > prefixEnd(state, main.from) && main.to <= state.doc.lineAt(main.from).to;
  const line = text.replace(/\n$/, "").trimStart();
  const isOneLine = (from === LINE || from === MARKED) && line !== "" && !line.includes("\n");
  return isInText && isOneLine && !line.startsWith(">") ? line : null;
}

/** `text` with its items numbered from 1, the only number that starts a list
 *  under a line of text. */
export function countedFromOne(text: string): string {
  let count = 0;
  return text.replace(/^\d+(?=[.)][ \t])/gm, () => String(++count));
}

/** `text`, copied from `from`, as it is pasted behind other markers: with the
 *  prefix it was copied from behind where its lines need one to be read. */
export function pastedElsewhere(state: EditorState, text: string, from: string): string {
  if (isEmptyInQuote(text)) return text.replace(/[ \t>]/g, "");
  if (from === LINE) return withoutMargins(text, true);
  const prefix = from.replace(LEFT_OUT, "");
  const [first, ...lines] = text.split("\n");
  const rest = isEmptyInQuote(lines.join("\n")) ? lines.map(() => "") : lines;
  text = [first, ...rest].join("\n");
  if (prefix === "" || first.trim() === "" || from.startsWith(CODE)) return text;
  const at = state.selection.main.from;
  const hasItem = rest.some((line) => ITEM.test(line));
  const joinsText = at > prefixEnd(state, at) && !(hasItem && inContainer(state, state.doc.lineAt(at)));
  const isIndent = prefix.trim() === "";
  if (isIndent && !hasItem) return [first, ...rest.map((line) => (line.startsWith(prefix) ? line.slice(prefix.length) : line))].join("\n");
  if (joinsText && hasItem && !inContainer(state, state.doc.lineAt(at))) return countedFromOne(text);
  if (joinsText || (from.startsWith(INSIDE) && !hasItem)) return text;
  // An item's further line that an item follows stands for the item: what is
  // under it stays in one.
  return withoutMargins(isIndent && prefix.length > 1 ? `${prefix.slice(0, -2)}- ${text}` : prefix + text);
}
