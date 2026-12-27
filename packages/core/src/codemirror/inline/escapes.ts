/** Backslashes in front of signs that are text. */

import type { Cover, Inline, Part } from "./model";
import { countWhile } from "./sums";

/** What starts a block at the start of a line, up to the sign that a backslash
 *  makes text. */
const BLOCK_START = /^(\d{1,9})[.)](?=\s|$)|^(?:#{1,6}(?=\s|$)|[-+*](?=\s|$)|>|(?:-+|=+)\s*$|(?:[-*_]\s*){3,}$|`{3}|~{3}|\$\$|\[[ xX]\](?=\s)|\[[^\]]+\]:|(?=[^|]*\|)\|?(?:[ \t]*:?-+:?[ \t]*(?:\||$))+[ \t]*$)/;

/** What markdown reads as something else than its text, wherever it stands. */
const READ_OTHERWISE = /\\(?=[!-/:-@[-`{-~\n])|!(?=\[)|&(?=(?:#\d+|#x[a-f\d]+|\w+);)|<(?=[a-z/!?])/gi;

/** `inline` with a backslash in front of each of `places`. */
export function withBackslashes({ text, covers, atoms }: Inline, places: readonly number[]): Inline {
  // A place stands in front of its own backslash, so a style that starts
  // there takes it in.
  const moved = (offset: number) => offset + countWhile(places.length, (i) => places[i] < offset);
  let written = "";
  let done = 0;
  for (const place of places) {
    written += `${text.slice(done, place)}\\`;
    done = place;
  }
  written += text.slice(done);
  return {
    text: written,
    covers: covers.map((cover): Cover => ({ ...cover, from: moved(cover.from), to: moved(cover.to) })),
    atoms: [...atoms.map((atom) => ({ ...atom, from: moved(atom.from), to: moved(atom.to) })), ...places.map((place) => ({ from: moved(place), to: moved(place) + 2 }))].sort((a, b) => a.from - b.from),
  };
}

export interface Place {
  /** The text starts where its line's text does. */
  startsLine: boolean;
  isCell: boolean;
  /** Hashes at its end would be the heading's. */
  isHeading: boolean;
  /** What is drawn in place of its text, as a formula is. */
  drawn: readonly RegExp[];
}

/** `inline` with what stands in `parts`, which was code, kept as the text it
 *  shows. */
export function asText(inline: Inline, parts: readonly Part[], { startsLine, isCell, isHeading, drawn }: Place): Inline {
  const { text } = inline;
  const isIn = (from: number, to: number) => parts.some((part) => part.from < to && from < part.to);
  const places = new Set<number>();
  for (const { index } of text.matchAll(READ_OTHERWISE)) {
    // A cell reads the backslash of `\|` before anything else does.
    if (isIn(index, index + 1) && !(isCell && text.startsWith("\\|", index))) places.add(index);
  }
  for (const pattern of drawn) for (const match of text.matchAll(pattern)) if (isIn(match.index, match.index + match[0].length)) places.add(match.index);
  const hashes = isHeading ? /(?:^|[ \t])(?=#+[ \t]*$)/.exec(text) : null;
  if (hashes && isIn(hashes.index, text.length)) places.add(hashes.index + hashes[0].length);
  const quoteMarks = new Set(inline.atoms.filter(({ from, to }) => to === from + 1 && text[from] === ">").map(({ from }) => from));
  for (const { index } of text.matchAll(/^/gm)) {
    if (index === 0 && !startsLine) continue;
    let start = index;
    while (/[ \t]/.test(text[start] ?? "") || quoteMarks.has(start)) start += 1;
    const sign = BLOCK_START.exec(text.slice(start).split("\n", 1)[0]);
    if (sign && isIn(start, start + sign[0].length)) places.add(start + (sign[1]?.length ?? 0));
  }
  return places.size === 0 ? inline : withBackslashes(inline, [...places].sort((a, b) => a - b));
}
