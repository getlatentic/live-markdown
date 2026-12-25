/**
 * The one place that writes markers. A marker is read as one only beside
 * certain characters (CommonMark's flanking rule), so `settled` first draws
 * each style in to where its markers work, and `print` writes it down.
 */

import { isPadded } from "../core/inlineSpan";
import { type Cover, FLANKED, type Inline, type Style } from "./model";

const SIGN = /[\p{P}\p{S}]/u;
const isSpace = (char: string): boolean => char === "" || /\s/.test(char);
const isLetter = (char: string): boolean => !isSpace(char) && !SIGN.test(char);

/** Whether a marker is read as one, by the character on its own text's side
 *  and the one on the other. */
export const marksBetween = (own: string, other: string): boolean => !isSpace(own) && !(SIGN.test(own) && isLetter(other));

type End = "from" | "to";

/** `inline` with each style where its markers are read as markers. A style
 *  gives up the spaces and signs at its ends that stop them; one with no
 *  place left goes. */
export function settled(inline: Inline): Inline {
  // A link or a highlight of nothing but space is none.
  let covers = inline.covers.filter(({ style, from, to }) => style.name === "InlineCode" || FLANKED.has(style.name) || inline.text.slice(from, to).trim() !== "").map((cover) => ({ ...cover }));
  for (let changed = true; changed; ) {
    changed = false;
    // Inner first: an outer marker stands beside the inner one.
    for (const cover of [...covers].reverse()) {
      if (!FLANKED.has(cover.style.name)) continue;
      for (const end of ["from", "to"] as const) {
        while (cover.from < cover.to && !stands(inline, covers, cover, end)) {
          cover[end] = pastNext(inline, covers, cover, end);
          changed = true;
        }
      }
      if (cover.from >= cover.to) {
        covers = covers.filter((other) => other !== cover);
        continue;
      }
      // Another marker character runs together with other neighbours.
      const style = starred(inline, covers, cover);
      changed ||= style !== cover.style;
      cover.style = style;
    }
  }
  return { ...inline, covers: covers.map((cover) => (cover.style.name === "InlineCode" ? { ...cover, style: codeStyle(cover.style, inline.text.slice(cover.from, cover.to)) } : cover)) };
}

const markerAt = (cover: Cover, end: End): string => (end === "from" ? cover.style.open : cover.style.close);

/** The characters beside the marker of `cover` at `end`: the one on the side
 *  of its text, and the one past it. Markers written with the same character
 *  run together, so what counts is beyond them. */
function beside(inline: Inline, covers: readonly Cover[], cover: Cover, end: End): { own: string; other: string } {
  const at = cover[end];
  const char = markerAt(cover, end)[0];
  const index = covers.indexOf(cover);
  const here = covers.filter((each) => each !== cover && each[end] === at);
  const inner = here.filter((each) => covers.indexOf(each) > index);
  const outer = here.filter((each) => covers.indexOf(each) < index).reverse();
  // Past the marker come the outer ones, then those of what is next to it.
  const next = covers.filter((each) => each[end === "from" ? "to" : "from"] === at);
  const past = [...outer.map((each) => markerAt(each, end)), ...next.map((each) => markerAt(each, end === "from" ? "to" : "from"))];
  const textAt = (offset: number) => inline.text.charAt(offset);
  const before = textAt(at - 1);
  const after = textAt(at);
  const first = (markers: string[], text: string) => markers.find((marker) => marker[0] !== char)?.[0] ?? text;
  return end === "from"
    ? { own: first(inner.map((each) => each.style.open), after), other: first(past, before) }
    : { own: first(inner.map((each) => each.style.close), before), other: first(past, after) };
}

function stands(inline: Inline, covers: readonly Cover[], cover: Cover, end: End): boolean {
  const { own, other } = beside(inline, covers, cover, end);
  return marksBetween(own, other);
}

/** The end of `cover` moved in past the next whole thing: a style inside it,
 *  an atom, or a character. */
function pastNext({ text, atoms }: Inline, covers: readonly Cover[], cover: Cover, end: End): number {
  const at = cover[end];
  const whole = [...covers.slice(covers.indexOf(cover) + 1), ...atoms].filter((each) => each[end] === at && each.from >= cover.from && each.to <= cover.to);
  if (end === "from") return whole.length ? Math.max(...whole.map((each) => each.to)) : at + (text.codePointAt(at)! > 0xffff ? 2 : 1);
  if (whole.length) return Math.min(...whole.map((each) => each.from));
  return at - (/[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(text.slice(cover.from, at)) ? 2 : 1);
}

/** The style written with `*` where it has `_` beside a letter, which would
 *  be text. */
function starred(inline: Inline, covers: readonly Cover[], cover: Cover): Style {
  const { style } = cover;
  if (!style.open.startsWith("_")) return style;
  const inWord = (["from", "to"] as const).some((end) => isLetter(beside(inline, covers, cover, end).other));
  const marker = "*".repeat(style.open.length);
  return inWord ? { ...style, open: marker, close: marker } : style;
}

/** The style with backticks that the code itself does not have. */
function codeStyle(style: Style, code: string): Style {
  const runs = new Set((code.match(/`+/g) ?? []).map((run) => run.length));
  const written = /`+/.exec(style.open)![0];
  // One more space at each end than the reader is to see is taken off.
  const edge = code.startsWith("`") || code.endsWith("`") || isPadded(code);
  const blank = code.trim() === "" && style.open.endsWith(" ");
  if (!runs.has(written.length) && !edge && !blank) return style;
  const fence = runs.has(written.length) ? "`".repeat(Math.max(...runs) + 1) : written;
  const space = edge ? " " : "";
  return { ...style, open: fence + space, close: space + fence };
}

export interface Printed {
  source: string;
  /** Where the character at `offset` of the text is written, after the
   *  markers in front of it. */
  before: (offset: number) => number;
  /** Where the text up to `offset` ends, in front of the markers after it. */
  after: (offset: number) => number;
}

/** `inline`, already settled, as markdown. */
export function print({ text, covers }: Inline): Printed {
  const opens = new Map<number, string>();
  const closes = new Map<number, string>();
  for (const { style, from, to } of covers) {
    opens.set(from, (opens.get(from) ?? "") + style.open);
    closes.set(to, style.close + (closes.get(to) ?? ""));
  }
  const places = [...new Set([...opens.keys(), ...closes.keys()])].sort((a, b) => a - b);
  let source = "";
  let done = 0;
  for (const place of places) {
    source += text.slice(done, place) + (closes.get(place) ?? "") + (opens.get(place) ?? "");
    done = place;
  }
  source += text.slice(done);
  const markersUpTo = (offset: number, all: boolean) =>
    places.filter((place) => place < offset || (all && place === offset)).reduce((length, place) => length + (closes.get(place)?.length ?? 0) + (opens.get(place)?.length ?? 0), 0);
  return { source, before: (offset) => offset + markersUpTo(offset, true), after: (offset) => offset + markersUpTo(offset, false) };
}
