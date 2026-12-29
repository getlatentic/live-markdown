/**
 * The one place that writes markers. A marker is read as one only beside
 * certain characters (CommonMark's flanking rule), so `settled` first draws
 * each style in to where its markers work, and `print` writes it down.
 */

import { isAddress, isPadded } from "../core/inlineSpan";
import { FLANKED, type Inline, type Part, type Style } from "./model";
import { countWhile, sums } from "./sums";

const SIGN = /[\p{P}\p{S}]/u;
const isSpace = (char: string): boolean => char === "" || /\s/.test(char);
const isLetter = (char: string): boolean => !isSpace(char) && !SIGN.test(char);

/** Whether a marker is read as one, by the character on its own text's side
 *  and the one on the other. */
export const marksBetween = (own: string, other: string): boolean => !isSpace(own) && !(SIGN.test(own) && isLetter(other));

type End = "from" | "to";

interface Placed {
  style: Style;
  from: number;
  to: number;
  /** Its place among the covers: an outer one comes first. */
  readonly order: number;
}

/** The covers by where they start and where they end, each list outer first. */
class Ends {
  private readonly at = { from: new Map<number, Placed[]>(), to: new Map<number, Placed[]>() };

  constructor(covers: readonly Placed[]) {
    for (const cover of covers) for (const end of ["from", "to"] as const) this.add(cover, end);
  }

  of(end: End, place: number): readonly Placed[] {
    return this.at[end].get(place) ?? [];
  }

  move(cover: Placed, end: End, place: number): void {
    this.remove(cover, end);
    cover[end] = place;
    this.add(cover, end);
  }

  remove(cover: Placed, end: End): void {
    this.at[end].set(cover[end], this.of(end, cover[end]).filter((other) => other !== cover));
  }

  private add(cover: Placed, end: End): void {
    this.at[end].set(cover[end], [...this.of(end, cover[end]), cover].sort((a, b) => a.order - b.order));
  }
}

/** `inline` with each style where its markers are read as markers. A style
 *  gives up the spaces and signs at its ends that stop them; one with no
 *  place left goes. */
export function settled(inline: Inline): Inline {
  // A link or a highlight of nothing but space is none, and neither is an
  // address cut to what is not one.
  let covers = inline.covers
    .filter(({ style, from, to }) => style.name === "InlineCode" || FLANKED.has(style.name) || (style.name === "Autolink" ? isAddress(inline.text.slice(from, to)) : inline.text.slice(from, to).trim() !== ""))
    .map((cover, order): Placed => ({ ...cover, order }));
  const ends = new Ends(covers);
  const atoms = { from: new Map(inline.atoms.map((atom) => [atom.from, atom])), to: new Map(inline.atoms.map((atom) => [atom.to, atom])) };
  for (let changed = true; changed; ) {
    changed = false;
    const gone = new Set<Placed>();
    // Inner first: an outer marker stands beside the inner one.
    for (const cover of [...covers].reverse()) {
      if (!FLANKED.has(cover.style.name)) continue;
      for (const end of ["from", "to"] as const) {
        while (cover.from < cover.to && !stands(inline, ends, cover, end)) {
          ends.move(cover, end, pastNext(inline, ends, atoms[end].get(cover[end]), cover, end));
          changed = true;
        }
      }
      if (cover.from >= cover.to) {
        gone.add(cover);
        for (const end of ["from", "to"] as const) ends.remove(cover, end);
        continue;
      }
      // Another marker character runs together with other neighbours.
      const style = starred(inline, ends, cover);
      changed ||= style !== cover.style;
      cover.style = style;
    }
    if (gone.size > 0) covers = covers.filter((cover) => !gone.has(cover));
  }
  return { ...inline, covers: covers.map(({ style, from, to }) => ({ style: style.name === "InlineCode" ? codeStyle(style, inline.text.slice(from, to), /(?:^|\n)[ \t]*$/.test(inline.text.slice(0, from))) : style, from, to })) };
}

const markerAt = (cover: Placed, end: End): string => (end === "from" ? cover.style.open : cover.style.close);

/** The characters beside the marker of `cover` at `end`: the one on the side
 *  of its text, and the one past it. Markers written with the same character
 *  run together, so what counts is beyond them. */
function beside(inline: Inline, ends: Ends, cover: Placed, end: End): { own: string; other: string } {
  const at = cover[end];
  const char = markerAt(cover, end)[0];
  const here = ends.of(end, at);
  const inner = here.filter((each) => each.order > cover.order);
  const outer = here.filter((each) => each.order < cover.order).reverse();
  // Past the marker come the outer ones, then those of what is next to it.
  const facing = end === "from" ? "to" : "from";
  const past = [...outer.map((each) => markerAt(each, end)), ...ends.of(facing, at).map((each) => markerAt(each, facing))];
  const before = inline.text.charAt(at - 1);
  const after = inline.text.charAt(at);
  const first = (markers: string[], text: string) => markers.find((marker) => marker[0] !== char)?.[0] ?? text;
  return end === "from"
    ? { own: first(inner.map((each) => each.style.open), after), other: first(past, before) }
    : { own: first(inner.map((each) => each.style.close), before), other: first(past, after) };
}

function stands(inline: Inline, ends: Ends, cover: Placed, end: End): boolean {
  const { own, other } = beside(inline, ends, cover, end);
  return marksBetween(own, other);
}

/** The end of `cover` moved in past the next whole thing: a style inside it,
 *  an atom, or a character. */
function pastNext({ text }: Inline, ends: Ends, atom: Part | undefined, cover: Placed, end: End): number {
  const at = cover[end];
  const inner: Part[] = ends.of(end, at).filter((each) => each.order > cover.order);
  const whole = (atom ? [...inner, atom] : inner).filter((each) => each.from >= cover.from && each.to <= cover.to);
  if (end === "from") return whole.length ? Math.max(...whole.map((each) => each.to)) : at + (text.codePointAt(at)! > 0xffff ? 2 : 1);
  if (whole.length) return Math.min(...whole.map((each) => each.from));
  return at - (/[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(text.slice(Math.max(cover.from, at - 2), at)) ? 2 : 1);
}

/** The style written with `*` where it has `_` beside a letter, which would
 *  be text. */
function starred(inline: Inline, ends: Ends, cover: Placed): Style {
  const { style } = cover;
  if (!style.open.startsWith("_")) return style;
  const inWord = (["from", "to"] as const).some((end) => isLetter(beside(inline, ends, cover, end).other));
  const marker = "*".repeat(style.open.length);
  return inWord ? { ...style, open: marker, close: marker } : style;
}

/** The style with backticks that the code itself does not have. Three at the
 *  start of a line, with their end on another, would open a block of code. */
function codeStyle(style: Style, code: string, startsLine: boolean): Style {
  const runs = new Set((code.match(/`+/g) ?? []).map((run) => run.length));
  const asWritten = /`+/.exec(style.open)![0];
  const opensBlock = startsLine && asWritten.length > 2 && code.includes("\n");
  const written = (opensBlock && ["`", "``"].find((fence) => !runs.has(fence.length))) || asWritten;
  // One more space at each end than the reader is to see is taken off.
  const edge = code.startsWith("`") || code.endsWith("`") || isPadded(code);
  const blank = code.trim() === "" && style.open.endsWith(" ");
  if (written === asWritten && !runs.has(written.length) && !edge && !blank) return style;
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
  const written = sums(places.map((place) => (closes.get(place)?.length ?? 0) + (opens.get(place)?.length ?? 0)));
  const markersUpTo = (offset: number, all: boolean) => written[countWhile(places.length, (i) => places[i] < offset || (all && places[i] === offset))];
  return { source, before: (offset) => offset + markersUpTo(offset, true), after: (offset) => offset + markersUpTo(offset, false) };
}
