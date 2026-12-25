/**
 * Styled text to markdown that is known to read back as it. The printer
 * knows the rules for markers; what it cannot foresee is a `*` that is text
 * in the note and meets a marker. So each way of writing the text is read
 * with the editor's own parser, and the first that says the same is taken.
 */

import { type Cover, FLANKED, type Inline, joined } from "./model";
import { print, type Printed, settled } from "./print";

/** A character that could be a marker or a part of one. */
const MARKER = /[*_~`=[\]<\\]/;

/** Whether the text has a character that another break or edit beside it
 *  could make a marker. */
export const hasSigns = ({ text }: Inline): boolean => MARKER.test(text);

export interface Checked extends Printed {
  inline: Inline;
}

/** `inline` written so that `reads` gives it back. Null where no way of
 *  writing it does, and the edit that asks for it must not be made. With
 *  `isExact`, a sign that was text stays text. */
export function checked(inline: Inline, reads: (source: string) => Inline, isExact = false): Checked | null {
  for (const way of WAYS) {
    const tried = way(inline);
    const printed = print(tried);
    const got = reads(printed.source);
    if (saysTheSame(tried, got) && !(isExact && got.text !== tried.text)) return { ...printed, inline: tried };
  }
  return null;
}

/** From the plainest to the surest. */
const WAYS: readonly ((inline: Inline) => Inline)[] = [
  settled,
  (inline) => settled(escaped(settled(inline), true)),
  (inline) => settled(escaped(settled(inline), false)),
  (inline) => settled(escaped(settled(offSigns(inline)), false)),
];

/** `inline` with no bold, italic or struck sign at the end of a style. Where
 *  two styles cross at a sign there may be no markers that say so. */
function offSigns(inline: Inline): Inline {
  const covers = inline.covers.flatMap((cover) => {
    if (!FLANKED.has(cover.style.name)) return [cover];
    const text = inline.text.slice(cover.from, cover.to);
    const from = cover.from + /^[\s\p{P}\p{S}]*/u.exec(text)![0].length;
    const to = cover.to - /[\s\p{P}\p{S}]*$/u.exec(text)![0].length;
    return from < to ? [{ ...cover, from, to }] : [];
  });
  return joined({ ...inline, covers });
}

/** `inline` with a backslash before the characters that could be markers:
 *  those that touch the end of a style, or all of them. */
function escaped(inline: Inline, atEnds: boolean): Inline {
  const { text, covers, atoms } = inline;
  const isAtom = (at: number) => atoms.some((atom) => atom.from <= at && at < atom.to);
  const isCode = (at: number) => covers.some(({ style, from, to }) => style.name === "InlineCode" && from <= at && at < to);
  const ends = new Set(covers.flatMap(({ from, to }) => [from, to]));
  const touchesEnd = (at: number) => {
    let [from, to] = [at, at + 1];
    while (from > 0 && text[from - 1] === text[at]) from -= 1;
    while (text[to] === text[at]) to += 1;
    for (let i = from; i <= to; i++) if (ends.has(i)) return true;
    return false;
  };
  const places = [...text].length === 0 ? [] : Array.from({ length: text.length }, (_, at) => at).filter((at) => MARKER.test(text[at]) && !isAtom(at) && !isCode(at) && (!atEnds || touchesEnd(at)));
  if (places.length === 0) return inline;
  // A place stands in front of its own backslash, so a style that starts
  // there takes it in.
  const moved = (offset: number) => offset + places.filter((place) => place < offset).length;
  let written = "";
  text.split("").forEach((char, at) => (written += (places.includes(at) ? "\\" : "") + char));
  return {
    text: written,
    covers: covers.map((cover): Cover => ({ ...cover, from: moved(cover.from), to: moved(cover.to) })),
    atoms: [...atoms.map(({ from, to }) => ({ from: moved(from), to: moved(to) })), ...places.map((place) => ({ from: moved(place), to: moved(place) + 2 }))].sort((a, b) => a.from - b.from),
  };
}

/** Whether `got` has every letter and style of `wanted`. A `*` that was text
 *  may have found its pair: a space taken out of `*a *` makes it italic. */
export function saysTheSame(wanted: Inline, got: Inline): boolean {
  const at: number[] = [];
  let taken = 0;
  for (let i = 0; i < wanted.text.length; i++) {
    at.push(taken);
    if (wanted.text[i] === got.text[taken]) taken += 1;
    else if (!MARKER.test(wanted.text[i])) return false;
  }
  at.push(taken);
  if (taken !== got.text.length) return false;
  const left = [...got.covers];
  for (const { style, from, to } of wanted.covers) {
    const found = left.findIndex((cover) => cover.style.name === style.name && cover.from === at[from] && cover.to === at[to]);
    if (found < 0) return false;
    left.splice(found, 1);
  }
  return left.length === 0 || got.text.length < wanted.text.length;
}
