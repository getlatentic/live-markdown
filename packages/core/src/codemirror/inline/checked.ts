/**
 * Styled text to markdown that is known to read back as it. The printer
 * knows the rules for markers; what it cannot foresee is a `*` that is text
 * in the note and meets a marker. So each way of writing the text is read
 * with the editor's own parser, and the first that says the same is taken.
 */

import { type Cover, FLANKED, type Inline, isPlain, joined, type Part } from "./model";
import { print, type Printed, settled } from "./print";
import { countWhile, sums } from "./sums";

/** A character that could be a marker or a part of one. */
const MARKER = /[*_~`=[\]<\\]/;

/** Whether the text has a character that another break or edit beside it
 *  could make a marker. */
export const hasSigns = ({ text }: Inline): boolean => MARKER.test(text);

export interface Checked extends Printed {
  inline: Inline;
}

export interface Allowed {
  /** Signs that are text stay text. */
  exact?: boolean;
  /** Text the user has just put in, which may complete a link. */
  typed?: Part;
  /** Where no markdown says all of it, a letter may lose a style: for an edit
   *  that has to be made, as a delete has. */
  lossy?: boolean;
}

/** `inline` written so that `reads` gives it back. Null where no way of
 *  writing it does, and the edit that asks for it must not be made. */
export function checked(inline: Inline, reads: (source: string) => Inline, { exact = false, typed, lossy = false }: Allowed = {}): Checked | null {
  const wanted = styledLetters(inline);
  let second: Checked | null = null;
  for (const way of WAYS) {
    const tried = way(inline);
    const keepsAll = styledLetters(tried) === wanted;
    if (!keepsAll && (!lossy || second)) continue;
    const printed = print(tried);
    const got = reads(printed.source);
    // The other ways put signs in, so `typed` is no longer where it was.
    if (!saysTheSame(tried, got, way === settled ? typed : undefined) || (exact && got.text !== tried.text)) continue;
    if (keepsAll) return { ...printed, inline: tried };
    second = { ...printed, inline: tried };
  }
  return second;
}

/** The bold, italic and struck letters. A space or a sign at the end of a
 *  style can do without it, and an entity is a sign. */
function styledLetters({ text, covers, atoms }: Inline): string {
  const letters = text.split("").map((char) => (/[\s\p{P}\p{S}]/u.test(char) ? 0 : 1));
  for (const { from, to } of atoms) if (text[from] === "&") letters.fill(0, from, to);
  const ordinals = sums(letters);
  const runs = covers.filter(({ style }) => FLANKED.has(style.name)).map(({ style, from, to }) => ({ name: style.name, from: ordinals[from], to: ordinals[to] })).filter(({ from, to }) => from < to);
  runs.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.from - b.from));
  const joinedRuns: typeof runs = [];
  for (const run of runs) {
    const last = joinedRuns[joinedRuns.length - 1];
    if (last && last.name === run.name && run.from <= last.to) last.to = Math.max(last.to, run.to);
    else joinedRuns.push({ ...run });
  }
  return joinedRuns.map(({ name, from, to }) => `${name} ${from} ${to}`).join();
}

/** From the plainest to the surest. */
const WAYS: readonly ((inline: Inline) => Inline)[] = [
  settled,
  (inline) => settled(underscored(inline)),
  (inline) => settled(setApart(inline)),
  // Italic that has no place left between two pieces of code leaves one.
  (inline) => settled(joined(settled(inline))),
  (inline) => settled(escaped(settled(inline), true)),
  (inline) => settled(escaped(settled(inline), false)),
  (inline) => settled(escaped(settled(offSigns(inline)), false)),
];

/** `inline` with `_` for bold and italic that hold more of the two. In
 *  `***a**b**c***` the markers in the middle close the outer ones. */
function underscored(inline: Inline): Inline {
  let end = -1;
  const covers = inline.covers.map((cover, i): Cover => {
    if (!cover.style.open.startsWith("*") || cover.from < end) return cover;
    end = cover.to;
    const next = inline.covers.slice(i + 1).find((other) => other.style.open.startsWith("*"));
    if (!next || next.from >= cover.to) return cover;
    return withUnderscores(cover);
  });
  return { ...inline, covers };
}

function withUnderscores(cover: Cover): Cover {
  const marker = "_".repeat(cover.style.open.length);
  return { ...cover, style: { ...cover.style, open: marker, close: marker } };
}

/** `inline` with `_` for bold or italic that another of the two follows at
 *  once: their `*` would be one run. */
function setApart(inline: Inline): Inline {
  const starts = new Set(inline.covers.filter(({ style }) => style.open.startsWith("*")).map(({ from }) => from));
  return { ...inline, covers: inline.covers.map((cover) => (cover.style.open.startsWith("*") && starts.has(cover.to) ? withUnderscores(cover) : cover)) };
}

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
  // The letters a backslash would not stand for a sign in front of.
  const fixed = new Uint8Array(text.length);
  for (const { from, to } of [...atoms, ...covers.filter(({ style }) => isPlain(style))]) fixed.fill(1, from, to);
  const ends = new Set(covers.flatMap(({ from, to }) => [from, to]));
  const touchesEnd = (at: number) => {
    let [from, to] = [at, at + 1];
    while (from > 0 && text[from - 1] === text[at]) from -= 1;
    while (text[to] === text[at]) to += 1;
    for (let i = from; i <= to; i++) if (ends.has(i)) return true;
    return false;
  };
  const places = Array.from({ length: text.length }, (_, at) => at).filter((at) => MARKER.test(text[at]) && !fixed[at] && (!atEnds || touchesEnd(at)));
  if (places.length === 0) return inline;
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

/** Whether `got` has every letter and style of `wanted`. A `*` that was text
 *  may have found its pair: a space taken out of `*a *` makes it italic. So
 *  may the brackets that `typed` completes. */
export function saysTheSame(wanted: Inline, got: Inline, typed?: Part): boolean {
  const completes = (i: number, close: string) => typed && i < typed.to && typed.from < i + close.length && wanted.text.startsWith(close, i);
  const at: number[] = [];
  let taken = 0;
  for (let i = 0; i < wanted.text.length; i++) {
    at.push(taken);
    if (wanted.text[i] === got.text[taken]) taken += 1;
    else {
      const link = got.covers.find((cover) => cover.style.name === "Link" && cover.to === taken && completes(i, cover.style.close));
      const length = link?.style.close.length ?? 1;
      if (!link && !MARKER.test(wanted.text[i])) return false;
      for (let hidden = 1; hidden < length; hidden++) at.push(taken);
      i += length - 1;
    }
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
