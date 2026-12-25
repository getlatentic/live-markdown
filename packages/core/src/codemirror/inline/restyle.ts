/**
 * Styles put on or taken off text in the document. Only markers change, each
 * where it stands, so undo and redo map a selection onto the same text.
 */

import type { ChangeSpec, EditorState } from "@codemirror/state";

import { blockAround, readsAt } from "./block";
import { checked, type Checked } from "./checked";
import { placesIn } from "./edit";
import type { Inline } from "./model";
import { print } from "./print";
import { read } from "./read";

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
 *  is so of all of them. */
export function restyle(state: EditorState, ranges: readonly TextRange[], edit: (inline: Inline, from: number, to: number) => Inline): Restyled | null {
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
    do parts.push({ from: offsetOf(ranges[i].from), to: offsetOf(Math.min(ranges[i].to, block.to)) });
    while (++i < ranges.length && ranges[i].to <= block.to);
    const wanted = parts.reduce((styled, part) => edit(styled, part.from, part.to), inline);
    const styled = checked(wanted, readsAt(state, block), { exact: true });
    const written = styled ?? asItStands(inline);
    isWritten ||= styled !== null;
    const places = placesIn(inline, written.inline);
    start ??= block.from + added + written.before(places[parts[0].from]);
    end = block.from + added + written.after(places[parts[parts.length - 1].to - 1] + 1);
    changes.push(...markerChanges(block.from, inline, wanted, written, places));
    added += written.source.length - (block.to - block.from);
  }
  return start === null || !isWritten ? null : { changes, from: start, to: end };
}

const asItStands = (inline: Inline): Checked => ({ ...print(inline), inline });

/** What changes between the letters, which stay. */
function markerChanges(blockFrom: number, old: Inline, wanted: Inline, written: Checked, places: readonly number[]): ChangeSpec[] {
  const was = print(old);
  const oldSource = was.source;
  const changes: ChangeSpec[] = [];
  let [oldEnd, newEnd] = [0, 0];
  for (let at = 0; at <= wanted.text.length; at++) {
    const isLast = at === wanted.text.length;
    const oldStart = isLast ? oldSource.length : was.before(at);
    const newStart = isLast ? written.source.length : written.before(places[at]);
    const insert = written.source.slice(newEnd, newStart);
    if (oldSource.slice(oldEnd, oldStart) !== insert) changes.push({ from: blockFrom + oldEnd, to: blockFrom + oldStart, insert });
    [oldEnd, newEnd] = [oldStart + 1, newStart + 1];
  }
  return changes;
}
