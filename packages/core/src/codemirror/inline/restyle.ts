/**
 * Styles put on or taken off text in the document. Only markers change, each
 * where it stands, so undo and redo map a selection onto the same text.
 */

import type { ChangeSpec, EditorState } from "@codemirror/state";

import { inlineScanRulesFacet } from "../core/inlineScan";
import { blockAround, type Block, readsAt, textStart } from "./block";
import { checked, type Checked } from "./checked";
import { outOfEscape, placesIn } from "./edit";
import { asText } from "./escapes";
import { type Inline, isPlain, type Part } from "./model";
import { print } from "./print";
import { read } from "./read";
import { countWhile } from "./sums";

export interface TextRange {
  readonly from: number;
  readonly to: number;
}

export interface Restyled {
  changes: ChangeSpec[];
  /** Where the text of the ranges starts and ends once the changes apply,
   *  between the markers. */
  from: number;
  to: number;
}

/** Whether `test` says so of the text of each of `ranges`. */
export const everyPart = (state: EditorState, ranges: readonly TextRange[], test: (inline: Inline, from: number, to: number) => boolean): boolean =>
  ranges.every((range) => {
    const block = blockAround(state, range.from, range.to);
    const { inline, offsetOf } = read(state, block.from, block.to);
    return test(inline, offsetOf(range.from), offsetOf(range.to));
  });

/** Whether the range holds a letter, not hidden markers alone. */
export function holdsText(state: EditorState, { from, to }: TextRange): boolean {
  const block = blockAround(state, from, to);
  const { offsetOf } = read(state, block.from, block.to);
  return offsetOf(from) < offsetOf(to);
}

/** `edit` made to each of `ranges`, which are in order and each in one block.
 *  A block stays as it is where no markdown says the result. Null where that
 *  is so of all of them. Text that becomes code loses the backslashes in front
 *  of its signs, which would show, and what was code gets those it needs. */
export function restyle(state: EditorState, ranges: readonly TextRange[], edit: (inline: Inline, from: number, to: number) => Inline, becomes?: "code" | "text"): Restyled | null {
  const changes: ChangeSpec[] = [];
  let added = 0;
  let start: number | null = null;
  let isWritten = false;
  let end = 0;
  for (let i = 0; i < ranges.length; ) {
    // All that is selected of one paragraph is read and written at once.
    const block = blockAround(state, ranges[i].from, ranges[ranges.length - 1].to);
    const { inline, offsetOf } = read(state, block.from, block.to);
    const parts: TextRange[] = [];
    do parts.push({ from: offsetOf(outOfEscape(state, ranges[i].from)), to: offsetOf(Math.min(outOfEscape(state, ranges[i].to), block.to)) });
    while (++i < ranges.length && ranges[i].to <= block.to);
    const bare = becomes ? withoutLetters(inline, becomes === "code" ? escapesIn(inline, parts, block) : edgeSpaces(state, block, inline, parts)) : { inline, letters: identity(inline) };
    const own = parts.map(({ from, to }) => ({ from: countUntil(bare.letters, from), to: countUntil(bare.letters, to) }));
    const edited = own.reduce((text, part) => edit(text, part.from, part.to), bare.inline);
    const styled = checked(becomes === "text" ? codeAsText(state, block, bare.inline, edited) : edited, readsAt(state, block), { exact: true });
    const written = styled ?? asItStands(inline);
    const [letters, stood] = styled ? [bare.letters, own] : [identity(inline), parts];
    isWritten ||= styled !== null;
    const places = placesIn(styled ? bare.inline : inline, written.inline);
    const first = places[stood[0].from];
    start ??= block.from + added + written.before(isEscapeAt(written.inline, first - 1) ? first - 1 : first);
    const last = places[stood[stood.length - 1].to - 1] + 1;
    end = block.from + added + written.after(isEscapeAt(written.inline, last - 1) ? last + 1 : last);
    changes.push(...markerChanges(block.from, inline, letters, written, places));
    added += written.source.length - (block.to - block.from);
  }
  return start === null || !isWritten ? null : { changes, from: start, to: end };
}

/** Whether a backslash and its sign start at `at`. */
const isEscapeAt = ({ text, atoms }: Inline, at: number): boolean => text[at] === "\\" && atoms.some(({ from, to }) => from === at && to === at + 2);

const identity = ({ text }: Inline): number[] => Array.from({ length: text.length }, (_, at) => at);

/** How many of `letters` stand in front of `at`. */
const countUntil = (letters: readonly number[], at: number): number => countWhile(letters.length, (i) => letters[i] < at);

/** `edited` with what is no longer the code it was in `inline` as text. */
function codeAsText(state: EditorState, block: Block, inline: Inline, edited: Inline): Inline {
  const codeIn = ({ covers }: Inline): Part[] => covers.filter(({ style }) => style.name === "InlineCode");
  const left = codeIn(edited);
  const parts = codeIn(inline).filter((code) => !left.some(({ from, to }) => from <= code.from && code.to <= to));
  const drawn = state.facet(inlineScanRulesFacet).filter((rule) => !rule.text).map(({ pattern }) => pattern);
  return asText(edited, parts, { startsLine: startsLine(state, block), isCell: block.isCell === true, isHeading: block.isHeading === true, drawn });
}

const startsLine = (state: EditorState, block: Block): boolean => block.from <= textStart(state, block.from);

/** The spaces of code in `parts` that no reader sees in text, and that make
 *  something else of it: a block of code at its start, a break at a line's end. */
function edgeSpaces(state: EditorState, block: Block, { text, covers }: Inline, parts: readonly TextRange[]): Set<number> {
  const code = covers.filter(({ style }) => style.name === "InlineCode");
  const isIn = (ranges: readonly TextRange[], at: number) => ranges.some(({ from, to }) => from <= at && at < to);
  const spaces = [...text.matchAll(startsLine(state, block) ? /^[ \t]+|[ \t]+(?=\n)/g : /[ \t]+(?=\n)/g)];
  return new Set(spaces.flatMap(({ index, 0: run }) => Array.from(run, (_, i) => index + i)).filter((at) => isIn(code, at) && isIn(parts, at)));
}

/** The backslashes of the escapes in `parts`. One in a wikilink is a part of its name, and one in front
 *  of a `|` in a cell keeps the cell whole, in code too. */
function escapesIn({ text, covers, atoms }: Inline, parts: readonly TextRange[], { isCell }: Block): Set<number> {
  const plain = covers.filter(({ style }) => isPlain(style));
  const stays = ({ from, to }: TextRange) => (isCell && text[from + 1] === "|") || plain.some((cover) => cover.from <= from && to <= cover.to);
  const isEscape = ({ from, to }: TextRange) => to - from === 2 && text[from] === "\\" && !stays({ from, to }) && parts.some((part) => part.from <= from && to <= part.to);
  return new Set(atoms.filter(isEscape).map(({ from }) => from));
}

/** `inline` without the letters at `dropped`, and where each letter left was. */
function withoutLetters(inline: Inline, dropped: ReadonlySet<number>): { inline: Inline; letters: number[] } {
  if (dropped.size === 0) return { inline, letters: identity(inline) };
  const { text, covers, atoms } = inline;
  const letters = identity(inline).filter((at) => !dropped.has(at));
  const moved = <T extends TextRange>(range: T): T => ({ ...range, from: countUntil(letters, range.from), to: countUntil(letters, range.to) });
  return { inline: { text: letters.map((at) => text[at]).join(""), covers: covers.map(moved), atoms: atoms.filter(({ from }) => !dropped.has(from)).map(moved) }, letters };
}

const asItStands = (inline: Inline): Checked => ({ ...print(inline), inline });

/** What changes between the letters that stay, which are at `letters` of `old`. */
function markerChanges(blockFrom: number, old: Inline, letters: readonly number[], written: Checked, places: readonly number[]): ChangeSpec[] {
  const was = print(old);
  const oldSource = was.source;
  const changes: ChangeSpec[] = [];
  let [oldEnd, newEnd] = [0, 0];
  for (let at = 0; at <= letters.length; at++) {
    const isLast = at === letters.length;
    const oldStart = isLast ? oldSource.length : was.before(letters[at]);
    const newStart = isLast ? written.source.length : written.before(places[at]);
    const insert = written.source.slice(newEnd, newStart);
    if (oldSource.slice(oldEnd, oldStart) !== insert) changes.push({ from: blockFrom + oldEnd, to: blockFrom + oldStart, insert });
    [oldEnd, newEnd] = [oldStart + 1, newStart + 1];
  }
  return changes;
}
