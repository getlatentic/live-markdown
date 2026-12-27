/**
 * A paste, as an operation on the lines it lands in. What is pasted is read
 * as a note of its own. Its first line gives its text to the line at the
 * caret and leaves its marker behind; the lines under it are placed by
 * `pastedRows.ts`. A block that cannot join a line of text, as a code block,
 * goes on lines of its own under it. The parser then reads the result, and
 * where a pasted line would read in another way the paste is left as it is.
 */

import { language } from "@codemirror/language";
import { ChangeSet, EditorState, type Line, type Text } from "@codemirror/state";

import { inOpenFence, lineStructure, type LineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { textStartFrom } from "../core/textStart";
import { treeAt } from "../core/treeAt";
import { lineBreakSite } from "../interaction/lineBreak";
import { withoutMargins } from "./copiedMargin";
import { pastedInHeading } from "./joinedHeading";
import { cutAt, offsetIn } from "./enterInItem";
import { MARKER_START, pastMarker } from "./markers";
import type { Container, Item, ModelLine, Region } from "./model";
import { type Placed, placeRows, rowIn, within } from "./pastedRows";
import { printRegion } from "./print";
import { readSpan } from "./read";
import { type Edited, settle } from "./settle";
import { moveRestOfItem } from "./splitItem";
import { type Grow, inGrowingWindow, isGrow, type Lines } from "./window";

/** A paste as an edit, or as other text to paste in its place. */
export type PastedLines = Edited | { text: string };

const HEADING_MARK = /^#{1,6}(?:[ \t]+|$)/;
const CLOSING_HASHES = /[ \t]+#+[ \t]*$/;
/** The start of a line that stands in an item or a quote, or can. */
const IN_CONTAINER = /^(?:[ \t]+|[>*+-]|\d+[.)])\s*\S/;
/** An item without text, which is text itself right under a line of text. */
const EMPTY_ITEM = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]*$/;
/** Blocks a line of text above or below takes in, or is taken in by. */
const NEEDS_GAP: ReadonlySet<string> = new Set(["Table", "CodeBlock", "HTMLBlock", "HorizontalRule"]);

const isHeading = (line: ModelLine) => line.leaf.startsWith("ATXHeading");
const holdsText = (line: ModelLine) => line.leaf === "Paragraph" || line.leaf === "blank" || isHeading(line);

/** The text of a line without the marks of a heading or a task's box. */
function bareText(line: ModelLine): string {
  if (isHeading(line)) return line.text.replace(HEADING_MARK, "").replace(CLOSING_HASHES, "");
  return line.marks.size > 0 ? line.text.replace(/^\[[ xX]\][ \t]+/, "") : line.text;
}

/** `text` read as a note, by the grammar of `state`. */
function readPasted(state: EditorState, text: string): Region | null {
  const grammar = state.facet(language);
  if (!grammar) return null;
  const note = EditorState.create({ doc: text, extensions: grammar.extension });
  return readSpan(note, 1, note.doc.lines);
}

/** Whether `inserted` can go in at the caret as it is, told from the caret's
 *  line and the ends of the paste: a paste can be long, and most are plain. */
function goesInAsItIs(state: EditorState, line: Line, inserted: Text, { marked, atStart }: Landing, structure: LineStructure): boolean {
  const lastText = inserted.lines > 1 ? inserted.line(inserted.lines - 1).text : "";
  const wholeLines = inserted.lines > 1 && inserted.line(inserted.lines).text === "";
  if (inserted.lines === 1) return (!marked && atStart) || !/^[ \t]*(?:[#>*+-]|\d)/.test(inserted.line(1).text);
  if (!atStart || structure.quote) return false;
  if (marked) return wholeLines && /^(?:#|[-*+][ \t])/.test(line.text) && line.text.trim() !== bareMarker(line.text);
  return !(wholeLines && IN_CONTAINER.test(lastText)) && line.text.trim() === line.text && !inContainer(state, line);
}

/** The marker `text` is, when it is no more than one. */
const bareMarker = (text: string): string => /^(?:#+|[-*+])(?:[ \t]+\[[ xX]\])?(?=[ \t]*$)/.exec(text)?.[0] ?? "";

/** The paste of `inserted` at `pos`; null where it goes in as it is.
 *  `isMarkdown` says its markers are known to be markers. */
export function pasteLines(state: EditorState, pos: number, inserted: Text, isMarkdown = false): PastedLines | null {
  if (!markersHidden(state)) return null;
  return pastedInHeading(state, pos, inserted, (left) => pasteAt(left, pos, inserted, isMarkdown)) ?? pasteInEmptied(state, pos, inserted, isMarkdown) ?? pasteAt(state, pos, inserted, isMarkdown);
}

/** The paste of text in an item that has none, over lines of its own further
 *  down: those are its own only while it has text, so it is given a letter to
 *  paste in front of. */
function pasteInEmptied(state: EditorState, pos: number, inserted: Text, isMarkdown: boolean): Edited | null {
  const line = state.doc.lineAt(pos);
  if (pos !== line.to || !EMPTY_ITEM.test(line.text) || inserted.line(inserted.lines).length === 0 || line.number === state.doc.lines || state.doc.line(line.number + 1).text.trim() !== "") return null;
  const held = state.update({ changes: { from: pos, insert: "x" }, filter: false });
  const pasted = pasteAt(held.state, pos, inserted, isMarkdown);
  if (!pasted || !("changes" in pasted)) return null;
  const { changes, caret } = pasted;
  const { doc } = held.state.update({ changes, filter: false }).state;
  if (doc.sliceString(caret, caret + 1) !== "x") return null;
  const taken = ChangeSet.of({ from: caret, to: caret + 1 }, changes.newLength);
  return { changes: held.changes.compose(changes).compose(taken), caret };
}

function pasteAt(state: EditorState, pos: number, inserted: Text, isMarkdown: boolean): PastedLines | null {
  const line = state.doc.lineAt(pos);
  const structure = lineStructure(state, line);
  if (structure.inCode || inOpenFence(state, line)) return null;
  const textAt = textStartFrom(state, pos) ?? pos;
  const at = inserted.lines > 1 ? lineBreakSite(state, textAt) : textAt;
  const atStart = pastMarker(state.sliceDoc(line.from, at).replace(/^[ \t>]*/, "")).replace(HEADING_MARK, "").trim() === "";
  const landing = { marked: structure.heading !== null || structure.list !== null, atStart };
  if (goesInAsItIs(state, line, inserted, landing, structure)) return null;
  if (inserted.lines > 1 && isItemsEmptyLine(state, line)) return indented(state, line, withoutMargins(inserted.toString()));
  // An empty item takes the first line with text.
  const isEmptyItem = structure.list !== null && atStart && state.sliceDoc(at, line.to).trim() === "";
  const text = withoutMargins(isEmptyItem ? inserted.toString().replace(/^(?:[ \t]*\n)+(?=[^]*\S)/, "") : inserted.toString());
  const pasted = text.trim() === "" ? null : readPasted(state, text);
  if (!pasted) return null;
  const [first] = pasted.lines;
  const joins = landing.marked || !atStart;
  if (joins && marksAreText(state, line, pasted, landing, isMarkdown)) return null;
  if (pasted.lines.length === 1 && joins && !isQuoted(first)) {
    const bare = bareText(first);
    return bare === "" || bare === text ? null : { text: bare };
  }
  // Text between lines of text in no quote or item goes in as it is.
  const isPlain = first.leaf === "Paragraph" && first.containers.length === 0 && holdsText(pasted.lines[pasted.lines.length - 1]);
  if (isPlain && structure.heading === null && !text.endsWith("\n") && !inContainer(state, line)) return null;
  const own = { first: line.number, last: line.number };
  const attempt = (lines: Region) => inGrowingWindow(state, own, (window) => pasteIn(state, at, lines, landing, own, window));
  return attempt(pasted) ?? attempt({ ...pasted, lines: pasted.lines.map(keptText) });
}

/** Whether `line` is empty but for the indent of an item's text, so that text
 *  typed there is the item's. */
function isItemsEmptyLine(state: EditorState, line: Line): boolean {
  if (!/^[ \t]+$/.test(line.text)) return false;
  const typed = state.update({ changes: { from: line.to, insert: "x" } }).state;
  const [read] = readSpan(typed, line.number, line.number).lines;
  return read.containers.length > 0 && read.written === read.containers.length;
}

/** The paste with each of its lines behind the indent `line` has. */
function indented(state: EditorState, line: Line, text: string): Edited {
  const insert = text.replace(/^(?=.)/gm, line.text);
  return { changes: state.changes({ from: line.from, to: line.to, insert }), caret: line.from + insert.length };
}

/** Whether the marker the paste starts with is text to the user, as the `>`
 *  of `> 100 ms` pasted in a sentence. It is one where it meets a marker of
 *  its kind, starts a paste of several lines, or was copied as one. A number
 *  of four digits is a year or a quantity. */
function marksAreText(state: EditorState, line: Line, { lines }: Region, { atStart }: Landing, isMarkdown: boolean): boolean {
  const [first] = lines;
  const target = lineStructure(state, line);
  if (isHeading(first)) return !isMarkdown && lines.length === 1 && target.heading === null;
  const item = [...first.marks][0];
  if (!item) return lines.length === 1 && isQuoted(first) && !atStart;
  if (item.list.ordered && /^\d{4}/.test(item.marker)) return true;
  if (isMarkdown && !isQuoted(first)) return false;
  // A further item, or a line written in this one, shows it is an item.
  const isWrittenIn = (each: ModelLine) => each.leaf !== "blank" && each.containers.length > 0 && each.written === each.containers.length;
  if (lines.slice(1).some((each) => each.marks.size > 0 || isWrittenIn(each))) return false;
  return !(target.list && (atStart || lines.length > 1));
}

/** A pasted line of text that starts as an item does, as `2. b` under a
 *  line of text, with its marker escaped: in a list it can read as an item. */
function keptText(line: ModelLine): ModelLine {
  const isText = line.leaf === "Paragraph" && line.marks.size === 0 && MARKER_START.test(line.text.trimStart());
  return isText ? { ...line, text: line.text.replace(/^(\s*\d*)(?=[-*+.)])/, "$1\\") } : line;
}

/** Whether `line` is in a quote or an item, with its marker or without; in one
 *  of `names` where they are given. */
export function inContainer(state: EditorState, line: Line, names = ["Blockquote", "ListItem"]): boolean {
  for (let node: TreeNode | null = treeAt(state, line.to).resolveInner(line.to, -1); node; node = node.parent) {
    if (names.includes(node.name)) return true;
  }
  return false;
}

interface TreeNode {
  readonly name: string;
  readonly parent: TreeNode | null;
}

/** Where on its line the paste lands. */
interface Landing {
  /** The line has a list's marker or a heading's hashes. */
  marked: boolean;
  /** No text stands in front of the caret. */
  atStart: boolean;
}

/** The lines a paste makes of the one at the caret, and where the caret goes. */
interface Made {
  lines: ModelLine[];
  /** The line the caret goes on, and how much of it follows the caret. */
  caret: { line: number; after: number };
  /** The item the lines below the caret's line go on in. */
  lastItem: Item | null;
}

function pasteIn(state: EditorState, at: number, pasted: Region, landing: Landing, own: Lines, window: Lines): Edited | Grow | null {
  const region = readSpan(state, window.first, window.last);
  const index = own.first - region.firstLine;
  const line = region.lines[index];
  if (line.leaf === "Table") return null;
  // Whole lines end in a line break: the last line read is empty.
  const whole = pasted.lines.length > 1 && pasted.lines[pasted.lines.length - 1].source === "";
  const quote = quoteOf(pasted.lines);
  const inQuote = quote !== null && line.containers.some((container) => container.kind === "quote");
  const rows = pasted.lines.map((row) => ({ ...row, containers: inQuote ? row.containers.filter((container) => container !== quote) : [...row.containers], marks: new Set(row.marks) }));
  if (whole) rows.pop();
  const offset = Math.max(0, offsetIn(state, region, at));
  // A heading is one line: only text joins it.
  const goesAbove = landing.atStart && (whole || (isHeading(line) && (!holdsText(rows[0]) || isQuoted(rows[0])))) && line.text.slice(offset).trim() !== "";
  const made = goesAbove ? above(line, rows, offset) : apartFromText(into(state, line, rows, at, offset, landing, whole));
  const ownItem = line.containers[line.containers.length - 1];
  if (made.lastItem && ownItem?.kind === "item" && made.lastItem !== ownItem) moveRestOfItem(region, index, ownItem, made.lastItem);
  const apart = gapBelow(made, line, region.lines[index + 1]);
  if (apart.length > 0) writeMarks(region.lines, index + 1);
  // By `concat`: a paste can have more lines than a call takes arguments.
  // Under an item with no text its own lines read as code until it has some.
  const isEmptyItem = line.marks.size > 0 ? line.text.trim() === "" : EMPTY_ITEM.test(line.text);
  const rest = region.lines.slice(index + 1);
  const below = isEmptyItem ? rest : codeInItem(rest, made.lines[made.lines.length - 1]);
  if (below === "past the window") return window.last < state.doc.lines ? { grow: "below" } : null;
  region.lines = region.lines.slice(0, index).concat(made.lines, apart, below);
  const printed = printRegion(state, region);
  const changes = state.changes(printed.changes);
  const settled = settle(state, changes, own, window, { addsCode: true });
  if (settled === null || isGrow(settled)) return settled;
  const placed = made.caret.line + index;
  const caret = settled.then.mapPos(printed.lineStarts[placed] + printed.texts[placed].length - made.caret.after, 1);
  return readsAs(state, settled.changes, made.lines, own.first) ? { changes: settled.changes, caret } : null;
}

/** The quote all of `lines` stand in, null where they do not: pasted in a
 *  quote, they are more of it. */
function quoteOf(lines: readonly ModelLine[]): Container | null {
  const quote = lines.find((line) => line.leaf !== "blank")?.containers[0];
  return quote?.kind === "quote" && lines.every((line) => line.containers[0] === quote || line.source === "") ? quote : null;
}

const isQuoted = (row: ModelLine): boolean => row.containers.some((container) => container.kind === "quote");

/** Whole lines go above the line at the caret, which keeps its text. */
function above(line: ModelLine, rows: ModelLine[], offset: number): Made {
  const base = line.containers.filter((container) => container.kind === "quote" || !line.marks.has(container));
  const lines = within(rows, base);
  const last = lines[lines.length - 1];
  let apart: ModelLine[] = [];
  if (startsNoList(line) && last.leaf === "Paragraph" && !sameList(last.containers[base.length], line)) apart = blankIn(last, base);
  else if (!isHeading(line) && line.marks.size === 0) apart = gap(last, line.containers);
  return { lines: [...lines, ...apart, line], caret: { line: lines.length + apart.length, after: line.text.length - offset }, lastItem: null };
}

function into(state: EditorState, line: ModelLine, rows: ModelLine[], at: number, offset: number, landing: Landing, whole: boolean): Made {
  const [first, ...rest] = rows;
  const joins = holdsText(first) && !isQuoted(first) && (landing.marked || !landing.atStart);
  const { before, after } = cutText(state, line, at, offset);
  const placed: Placed = joins ? placeRows(rest, line.containers, first.containers) : { rows: within(rows, line.containers), lastItem: null };
  let lines: ModelLine[] = [];
  if (joins) lines.push({ ...line, text: withSpace(before, line.text[offset - 1]) + bareText(first) });
  else if (landing.atStart) {
    // The block starts on the caret's line, behind the line's own marker.
    const [head] = placed.rows;
    placed.rows.shift();
    lines.push({ ...line, containers: head.containers, marks: new Set([...line.marks, ...head.marks]), written: head.written, text: ruleText(head, line), leaf: head.leaf });
  } else lines.push({ ...line, text: before }, ...(NEEDS_GAP.has(first.leaf) ? blankIn(first, line.containers) : []));
  lines = lines.concat(joins ? spelledAs(line, placed.rows) : placed.rows);
  const last = lines[lines.length - 1];
  const lastRow = rows[rows.length - 1];
  if (!whole && (rows.length === 1 ? joins : holdsText(lastRow))) {
    const rest = /^[ \t]/.test(line.text.slice(offset)) && !/^[ \t]/.test(after) ? ` ${after}` : after;
    lines[lines.length - 1] = { ...last, text: last.text + rest };
    return { lines, caret: { line: lines.length - 1, after: rest.length }, lastItem: placed.lastItem };
  }
  if (!whole && after.trim() === "") return { lines, caret: { line: lines.length - 1, after: 0 }, lastItem: placed.lastItem };
  const containers = joins && placed.lastItem ? [...line.containers.slice(0, -1), placed.lastItem] : line.containers;
  if (after.trim() === "") {
    // The caret's empty line leaves the item, and stays in the quote.
    const quote = containers.map(({ kind }) => kind).lastIndexOf("quote");
    lines.push({ ...rowIn(line, containers.slice(0, quote + 1), new Set()), text: "", leaf: "blank", forTyping: quote >= 0 });
    return { lines, caret: { line: lines.length - 1, after: 0 }, lastItem: placed.lastItem };
  }
  lines.push(...gap(lines[lines.length - 1], containers), { ...rowIn(line, [...containers], new Set()), text: after, leaf: "Paragraph" });
  return { lines, caret: { line: lines.length - 1, after: after.length }, lastItem: placed.lastItem };
}

/** `rows` with those that carry on the paragraph of `line` written behind the
 *  prefix it has: one without its quote mark is under one without. */
function spelledAs(line: ModelLine, rows: ModelLine[]): ModelLine[] {
  if (line.marks.size > 0 || line.leaf !== "Paragraph") return rows;
  const goesOn = (row: ModelLine) => row.leaf === "Paragraph" && row.marks.size === 0 && row.containers.length === line.containers.length;
  const end = rows.findIndex((row) => !goesOn(row));
  return rows.map((row, i) => (end < 0 || i < end ? { ...row, written: line.written, spelled: line.spelled } : row));
}

/** Whether the item `below` starts its list right under a line of text, where
 *  one with no text or with a number other than 1 is text. */
function itemReadsAsText(above: ModelLine, below: ModelLine): boolean {
  const isFirst = above.containers[below.containers.length - below.marks.size]?.kind !== "item";
  return isFirst && above.leaf === "Paragraph" && (below.text.trim() === "" || startsNoList(below));
}

/** The pasted lines with an empty line where the first of them starts an item
 *  that would be text right under the line at the caret. */
function apartFromText(made: Made): Made {
  const [line, first] = made.lines;
  if (!first || first.marks.size === 0 || !itemReadsAsText(line, first)) return made;
  const gap = blankIn(first, first.containers.slice(0, first.containers.length - first.marks.size));
  return { ...made, lines: [line].concat(gap, made.lines.slice(1)), caret: { ...made.caret, line: made.caret.line + (made.caret.line > 0 ? 1 : 0) } };
}

/** The empty line under a paste that ends in an item or a quote of its own,
 *  which would take in the line of text `below`: one that stood apart from
 *  the caret's line, or went on from it where no text goes down with the
 *  paste. */
function gapBelow({ lines, caret, lastItem }: Made, line: ModelLine, below: ModelLine | undefined): ModelLine[] {
  if (below && below.marks.size > 0) return itemReadsAsText(lines[lines.length - 1], below) ? blankIn(below, below.containers.slice(0, below.containers.length - below.marks.size)) : [];
  if (below?.leaf !== "Paragraph") return [];
  const stoodApart = line.leaf === "blank" && below.written === below.containers.length;
  const wentOn = below.continuesParagraph && lastItem === null && caret.after === 0;
  return stoodApart || wentOn ? gap(lines[lines.length - 1], below.containers) : [];
}

/** The lines `below` a paste, with indented code that comes first there put in
 *  the items the paste ends in: under an item the same indent is no code. */
function codeInItem(below: ModelLine[], last: ModelLine): ModelLine[] | "past the window" {
  const from = below.findIndex((line) => line.leaf !== "blank");
  const code = below[from];
  if (code?.leaf !== "CodeBlock" || code.marks.size > 0) return below;
  const under = last.containers.slice(code.containers.length);
  const quote = under.findIndex(({ kind }) => kind === "quote");
  const items = quote < 0 ? under : under.slice(0, quote);
  if (items.length === 0 || code.containers.some((container, i) => last.containers[i] !== container)) return below;
  const isOfCode = (line: ModelLine) => line.leaf === "CodeBlock" && kinds(line) === kinds(code);
  const end = below.findIndex((line, i) => i > from && !isOfCode(line) && line.leaf !== "blank");
  if (end < 0 && !below[below.length - 1].endsLeaf) return "past the window";
  return below.map((line, i) => (line.leaf === "CodeBlock" && (end < 0 || i < end) ? { ...line, containers: [...code.containers, ...items], written: code.containers.length + items.length } : line));
}

/** The rest of a paragraph parted from its start, from the line `first` on,
 *  with the quote marks a line may leave out only inside its paragraph. */
function writeMarks(lines: ModelLine[], first: number): void {
  for (let i = first; lines[i]?.continuesParagraph; i += 1) {
    const line = lines[i];
    if (line.containers.some(({ kind }) => kind === "quote")) lines[i] = { ...line, written: line.containers.length, spelled: null };
  }
}

/** The line's text up to the caret and after it, its styled text cut there. */
function cutText(state: EditorState, line: ModelLine, at: number, offset: number): { before: string; after: string } {
  const cut = cutAt(state, at, at, true);
  return { before: cut.first(line.text.slice(0, offset)), after: cut.second(line.text.slice(offset)) };
}

/** `before` with the space that stood at its end: a cut style drops it. */
const withSpace = (before: string, last: string | undefined): string => (last === " " && !before.endsWith(" ") ? `${before} ` : before);

/** A rule behind an item's marker: `- ---` is a rule and no item. */
const ruleText = (head: ModelLine, line: ModelLine): string => (head.leaf === "HorizontalRule" && line.marks.size > 0 ? "___" : head.text);

const blankIn = (beside: ModelLine, containers: readonly Container[]): ModelLine[] => [{ ...rowIn(beside, [...containers], new Set()), text: "", leaf: "blank" }];

/** Whether the item `line` starts reads as text right under a line of text:
 *  one with a number other than 1. */
const startsNoList = (line: ModelLine): boolean => [...line.marks].some((item) => item.list.ordered && !/^1[.)]/.test(item.marker));

/** Whether `container` is an item of a list the item `line` starts goes on. */
const sameList = (container: Container | undefined, line: ModelLine): boolean =>
  container?.kind === "item" && container.list.ordered && [...line.marks].some((item) => item.marker.slice(-1) === container.marker.slice(-1));

/** The empty line that keeps `beside` apart from a line of text in
 *  `containers`. An item's text would take in a line of text under it. */
function gap(beside: ModelLine, containers: readonly Container[]): ModelLine[] {
  return NEEDS_GAP.has(beside.leaf) || (beside.leaf === "Paragraph" && beside.containers.length > containers.length) ? blankIn(beside, containers) : [];
}

const kinds = (line: ModelLine) => line.containers.map((container) => container.kind).join();

/** Whether the parser reads each line of `made`, which start on the line
 *  `first`, in the containers it was written from, with its text. */
function readsAs(state: EditorState, changes: ChangeSet, made: readonly ModelLine[], first: number): boolean {
  const after = state.update({ changes }).state;
  const read = readSpan(after, first, first + made.length - 1).lines;
  return made.every((line, i) => line.text.trim() === "" || (kinds(line) === kinds(read[i]) && line.marks.size === read[i].marks.size && line.text.trim() === read[i].text.trim()));
}
