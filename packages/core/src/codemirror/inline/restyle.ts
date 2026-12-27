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
    const bare = becomes === "code" ? withoutEscapes(inline, parts, block) : { inline, letters: identity(inline) };
    const own = parts.map(({ from, to }) => ({ from: countUntil(bare.letters, from), to: countUntil(bare.letters, to) }));
    const edited = own.reduce((text, part) => edit(text, part.from, part.to), bare.inline);
    const styled = checked(becomes === "text" ? codeAsText(state, block, bare.inline, edited) : edited, readsAt(state, block), { exact: true });
    const written = styled ?? asItStands(inline);
    const [letters, stood] = styled ? [bare.letters, own] : [identity(inline), parts];
    isWritten ||= styled !== null;
    const places = placesIn(styled ? bare.inline : inline, written.inline);
    const first = places[stood[0].from];
    start ??= block.from + added + written.before(written.inline.atoms.some(({ from, to }) => from === first - 1 && first < to && written.inline.text[from] === "\\") ? first - 1 : first);
    end = block.from + added + written.after(places[stood[stood.length - 1].to - 1] + 1);
    changes.push(...markerChanges(block.from, inline, letters, written, places));
    added += written.source.length - (block.to - block.from);
  }
  return start === null || !isWritten ? null : { changes, from: start, to: end };
}

const identity = ({ text }: Inline): number[] => Array.from({ length: text.length }, (_, at) => at);

/** How many of `letters` stand in front of `at`. */
const countUntil = (letters: readonly number[], at: number): number => countWhile(letters.length, (i) => letters[i] < at);

/** `edited` with what is no longer the code it was in `inline` as text. */
function codeAsText(state: EditorState, block: Block, inline: Inline, edited: Inline): Inline {
  const codeIn = ({ covers }: Inline): Part[] => covers.filter(({ style }) => style.name === "InlineCode");
  const left = codeIn(edited);
  const parts = codeIn(inline).filter((code) => !left.some(({ from, to }) => from <= code.from && code.to <= to));
  const drawn = state.facet(inlineScanRulesFacet).filter((rule) => !rule.text).map(({ pattern }) => pattern);
  return asText(edited, parts, { startsLine: block.from <= textStart(state, block.from), isCell: block.isCell === true, drawn });
}

/** `inline` without the backslashes of the escapes in `parts`, and where each
 *  letter left was. One in a wikilink is a part of its name, and one in front
 *  of a `|` in a cell keeps the cell whole, in code too. */
function withoutEscapes(inline: Inline, parts: readonly TextRange[], { isCell }: Block): { inline: Inline; letters: number[] } {
  const { text, covers, atoms } = inline;
  const plain = covers.filter(({ style }) => isPlain(style));
  const stays = ({ from, to }: TextRange) => (isCell && text[from + 1] === "|") || plain.some((cover) => cover.from <= from && to <= cover.to);
  const isEscape = ({ from, to }: TextRange) => to - from === 2 && text[from] === "\\" && !stays({ from, to }) && parts.some((part) => part.from <= from && to <= part.to);
  const dropped = new Set(atoms.filter(isEscape).map(({ from }) => from));
  const letters = identity(inline).filter((at) => !dropped.has(at));
  const moved = <T extends TextRange>(range: T): T => ({ ...range, from: countUntil(letters, range.from), to: countUntil(letters, range.to) });
  return { inline: { text: letters.map((at) => text[at]).join(""), covers: covers.map(moved), atoms: atoms.filter((atom) => !isEscape(atom)).map(moved) }, letters };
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
