/**
 * What is under an edit reads as it did. The parser finds the item a line is
 * in, and whether it is code, by its indent and the lines above it, so an edit
 * can change both on lines it is not on. When the first line with text below
 * an edit reads otherwise after it, one of five things happened, and each has
 * a repair:
 *
 * - the edit put a line in an item without the item's indent: it gets it;
 * - it took all text of an item with an empty line under it, which no item can
 *   start with: the empty line goes, and comes back with the text
 *   (`interaction/closedGap.ts`);
 * - it took an item's marker: what was in the item moves out of it, and up to
 *   the item around it where that has no text left;
 * - it made an item above indented code: the code moves into it;
 * - it put text right above indented code: an empty line parts them.
 */

import { type ChangeSet, type EditorState, MapMode } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import { codeKeptApart, contentsMoved, gapBack, gapClosed, gapClosedOnMoved, linesIntoItem, movedWithoutIndent, type Repair } from "./contentsRepairs";
import { containersAfter, depthOf, hasItem, isItem, type Site } from "./editSite";
import { withListNumbers } from "./listNumbersAfter";
import type { Container, ModelLine, Region } from "./model";
import { readSpan } from "./read";

const isBlank = (text: string): boolean => /^[\s>]*$/.test(text);

interface How {
  /** The caret's place in the note the edit leaves: its line is the edit's. */
  caret?: number | null;
  /** Text indented further than its item asks for keeps that indent, as under
   *  a paste, which can be the item it is indented for. */
  keepsIndent?: boolean;
}

/** The changes that follow `edit`, or null where all below reads as it did.
 *  `after` is the state it leaves. An edit in several places is looked at
 *  under its first and under its last. */
export function contentsKept(state: EditorState, edit: ChangeSet, after: EditorState, { caret = null, keepsIndent = false }: How = {}): ChangeSet | null {
  const places: Place[] = [];
  edit.iterChangedRanges((fromA, toA, fromB, toB) => void places.push({ from: fromB, to: toB, start: fromA, end: toA }));
  // A line the edit only moves sideways is under it.
  while (places.length > 1 && isIndent(state, after, places[places.length - 1])) places.pop();
  if (places.length === 0) return null;
  const last = places[places.length - 1];
  // What the edit does on one line, it does in one place.
  let count = 1;
  while (count < places.length && state.doc.lineAt(places[count - 1].end).to >= places[count].start) count += 1;
  const first = { ...places[0], to: places[count - 1].to, end: places[count - 1].end };
  const to = Math.max(last.to, caret ?? 0);
  const under = repaired(state, edit, after, { ...last, from: first.from, to }, keepsIndent);
  if (count === places.length) return under;
  const made = under ? after.update({ changes: under, filter: false }).state : after;
  const all = under ? edit.compose(under) : edit;
  const site = under ? { ...first, from: under.mapPos(first.from, -1), to: under.mapPos(first.to, 1) } : first;
  const between = repaired(state, all, made, site, keepsIndent, places[count].start);
  return under && between ? under.compose(between) : (between ?? under);
}

/** Whether `place` has the indent of a line with text, and no more. */
function isIndent({ doc }: EditorState, after: EditorState, { from, to, start, end }: Place): boolean {
  const line = doc.lineAt(end);
  return after.sliceDoc(from, to).trim() === "" && start >= line.from && /^[ \t]*$/.test(line.text.slice(0, end - line.from)) && /^[ \t]*\S/.test(line.text.slice(end - line.from));
}

/** `edit` with the changes that follow it; null where there are none. */
export function withContentsKept(state: EditorState, edit: ChangeSet): ChangeSet | null {
  const then = contentsKept(state, edit, state.update({ changes: edit, filter: false }).state);
  return then && edit.compose(then);
}

/** Where an edit writes in the note it leaves, and what it replaces of the one
 *  before, from `start` to `end`. */
interface Place {
  from: number;
  to: number;
  start: number;
  end: number;
}

/** What is under `place`, kept as it reads, where it ends in front of `before`. */
function repaired(state: EditorState, edit: ChangeSet, after: EditorState, place: Place, keepsIndent: boolean, before = Infinity): ChangeSet | null {
  let site = siteOf(state, edit, after, place, keepsIndent);
  const [lineWas, lineIs] = [linesDown(state), linesDown(after)];
  for (;;) {
    if (!site || state.doc.line(site.below.was).to > before) return null;
    const [line, now] = [lineWas(site.below.was), lineIs(site.below.is)];
    const containers = containersAfter(site, line, [now]);
    // Text that goes on from the edit is text still, in the items it was in:
    // what is under it counts.
    if (!joinsText(line, now) || (line.startsLeaf && depthOf(now.containers) < depthOf(containers))) {
      const then = readsAs(wantedAs(site, line, containers), now, edit) ? null : repairedAt(site, state.doc.lineAt(place.start).number);
      // In an item that is gone, a block can stay as it is and the next not.
      if (then || depthOf(containers) === depthOf(line.containers)) return then;
    }
    site = nextBelow(site);
  }
}

/** The lines of a note, asked for from the top down, read more at a time the
 *  further down they go: a long item has as many blocks as it likes. */
function linesDown(state: EditorState): (number: number) => ModelLine {
  let read: Region = { firstLine: 0, count: 0, lines: [] };
  return (number) => {
    if (number < read.firstLine || number >= read.firstLine + read.count) read = readSpan(state, number, Math.min(state.doc.lines, number + 16 * read.count));
    return read.lines[number - read.firstLine];
  };
}

const joinsText = (line: ModelLine, now: ModelLine): boolean => line.leaf === "Paragraph" && now.continuesParagraph && line.text.trim() === now.text.trim();

/** The same edit, with the first line of the next block. */
function nextBelow(site: Site): Site | null {
  const { state, after, edit, below } = site;
  let was = state.doc.lineAt(leafEnd(state, below.was)).number + 1;
  while (was <= state.doc.lines && isBlank(state.doc.line(was).text)) was += 1;
  return was > state.doc.lines ? null : { ...site, under: was, below: { was, is: after.doc.lineAt(edit.mapPos(state.doc.line(was).to, -1)).number } };
}

/** Where the block that line `number` holds the text of ends. */
function leafEnd(state: EditorState, number: number): number {
  const { to } = state.doc.line(number);
  let end = to;
  for (let node = treeAt(state, to).resolveInner(to, -1); node.parent && !/^(?:ListItem|Blockquote|Document)$/.test(node.name); node = node.parent) end = Math.max(end, node.to);
  return end;
}

function repairedAt(site: Site, start: number): ChangeSet | null {
  const { state, after, edit, below } = site;
  const was = readSpan(state, Math.min(start, below.was), below.was);
  const is = readSpan(after, site.first, below.is);
  const line = was.lines[was.lines.length - 1];
  const now = is.lines[is.lines.length - 1];
  const containers = containersAfter(site, line, is.lines);
  // Past the end of its quote, an item holds nothing: what was in it leaves it.
  const inReach = containers.filter((container) => !isItem(container) || hasItem(now.containers, container));
  const attempts: [Repair, readonly Container[]][] = [[gapBack, containers], [linesIntoItem, containers], [gapClosed, containers], [gapClosedOnMoved, containers], [contentsMoved, containers], [contentsMoved, inReach], [movedWithoutIndent, containers], [codeKeptApart, containers]];
  for (const [repair, wanted] of attempts) {
    const changes = repair(site, was, is, wanted);
    const then = changes && withListNumbers(after, after.changes(changes));
    // A repair that takes the edit back is none.
    if (then && !then.empty && holds(site, wantedAs(site, line, wanted), then) && !edit.compose(then).apply(state.doc).eq(state.doc)) return then;
  }
  return null;
}

function siteOf(state: EditorState, edit: ChangeSet, after: EditorState, { from, to, end: endA }: Place, keepsIndent: boolean): Site | null {
  const first = after.doc.lineAt(from).number;
  const lastLine = after.doc.lineAt(to);
  // An edit up to the start of a line leaves that line as it is.
  const endLine = state.doc.lineAt(endA);
  const isWhole = endLine.from === endA && lastLine.from === to && endLine.text === lastLine.text;
  let was = isWhole ? endLine.number : endLine.number + 1;
  const under = was;
  while (was <= state.doc.lines && isBlank(state.doc.line(was).text)) was += 1;
  if (was > state.doc.lines) return null;
  const is = after.doc.lineAt(edit.mapPos(state.doc.line(was).to, -1)).number;
  const last = isWhole ? lastLine.number - 1 : lastLine.number;
  return { state, after, edit, first: Math.min(first, is), last, below: { was, is }, under, keepsIndent };
}

/** What is code on a line: a fence takes its own indent off its lines. */
const codeOf = ({ leaf, text }: ModelLine): string => (leaf === "CodeBlock" ? text : leaf === "FencedCode" ? text.trimStart() : "");

/** Whether `edit` wrote the marker at `mark` of the note it leaves. */
const isWritten = (edit: ChangeSet, mark: number): boolean => edit.invertedDesc.mapPos(mark, 1, MapMode.TrackAfter) === null;

/** How a line has to read: as `line`, in `containers`. */
interface Wanted {
  line: ModelLine;
  containers: readonly Container[];
  /** How many of the containers the edit wrote. */
  written: number;
  /** Whether it can go on in an item the edit wrote. */
  canGoIn: boolean;
  /** Whether it is a paragraph past an empty line. */
  isApart: boolean;
}

/** The items around a line, without those it starts, that `edit` wrote. */
const writtenAround = (edit: ChangeSet, containers: readonly Container[], { marks }: ModelLine): number =>
  containers.filter((item) => isItem(item) && !marks.has(item) && item.markAt !== null && isWritten(edit, item.markAt)).length;

const wantedAs = ({ state, edit, below, keepsIndent }: Site, line: ModelLine, containers: readonly Container[]): Wanted => {
  const isApart = line.leaf === "Paragraph" && line.marks.size === 0 && below.was > 1 && isBlank(state.doc.line(below.was - 1).text);
  return { line, containers, written: writtenAround(edit, containers, line), canGoIn: keepsIndent, isApart };
};

/** In the items it was in. It can go on in one above the edit too, unless it is
 *  a paragraph that stood apart in fewer, but in one the edit wrote only as
 *  code: under a new item, indented code can be code nowhere else. */
function isAsDeep(is: ModelLine, { line, containers, written, canGoIn, isApart }: Wanted, edit: ChangeSet): boolean {
  const deeper = depthOf(is.containers) - depthOf(containers);
  if (deeper <= 0 || is.leaf === "CodeBlock") return deeper >= 0;
  return writtenAround(edit, is.containers, is) > written ? canGoIn : !isApart || depthOf(is.containers) <= depthOf(line.containers);
}

/** Whether `is`, a line of the note `edit` leaves, reads as wanted. */
function readsAs(wanted: Wanted, is: ModelLine, edit: ChangeSet): boolean {
  const { line: was } = wanted;
  return was.leaf === is.leaf && was.marks.size === is.marks.size && (was.startsLeaf === is.startsLeaf || was.continuesParagraph || joinsText(was, is)) && codeOf(was) === codeOf(is) && isAsDeep(is, wanted, edit);
}

function holds({ after, below, edit }: Site, wanted: Wanted, then: ChangeSet): boolean {
  const { state } = after.update({ changes: then, filter: false });
  const { number } = state.doc.lineAt(then.mapPos(after.doc.line(below.is).to, -1));
  return readsAs(wanted, readSpan(state, number, number).lines[0], edit.compose(then));
}
