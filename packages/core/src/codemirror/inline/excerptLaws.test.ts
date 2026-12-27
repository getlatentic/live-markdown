// @vitest-environment jsdom
/** Any part of any short note, copied or dropped at any place of a few
 *  others, keeps every letter and its styles. */

import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";

import { hidesMarkers } from "../core/markersHidden";
import { editorDialect } from "../editorDialect";
import { pauses } from "../lineKeys/pause";
import { dropStyled, excerpt, styledExcerpt } from "./excerpt";
import { read } from "./read";

const EXTENSIONS = [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), hidesMarkers.of(true)];
const stateOf = (doc: string) => EditorState.create({ doc, extensions: EXTENSIONS });
const LEAD = "x ";

function* words(length: number): Generator<string> {
  if (length === 0) return void (yield "");
  for (const rest of words(length - 1)) for (const part of ["a", " ", "**", "*", "`", "[", "](u)"]) yield rest + part;
}

/** Each letter with the names of its styles. */
function letters(doc: string, from = 0): string[] {
  const { text, covers } = read(stateOf(doc), from, doc.length).inline;
  return [...text].flatMap((char, at) => (/[a-z]/.test(char) ? [[char, ...[...new Set(covers.filter((cover) => cover.from <= at && at < cover.to).map(({ style }) => style.name))].sort()].join("/")] : []));
}

function report(name: string, all: number, wrong: string[]): void {
  console.info(`LAW ${name}: ${all}, ${wrong.length} wrong`);
  expect(`${wrong.length} wrong\n${wrong.slice(0, 25).join("\n")}`).toBe("0 wrong\n");
}

/** Every selection of the text of every note. */
function* selections(length: number) {
  for (const source of words(length)) {
    const doc = LEAD + source;
    const state = stateOf(doc);
    const { inline, spans } = read(state, 0, doc.length);
    const inMarker = (pos: number) => spans.some((span) => (span.from < pos && pos < span.textFrom) || (span.textTo < pos && pos < span.to));
    if (inline.covers.length === 0) continue;
    const places = Array.from({ length: source.length + 1 }, (_, i) => LEAD.length + i).filter((pos) => !inMarker(pos));
    for (const from of places) for (const to of places) if (from < to) yield { doc, state, from, to };
  }
}

it("copied", async () => {
  const wrong: string[] = [];
  let all = 0;
  const pause = pauses(10_000);
  for (const { doc, state, from, to } of selections(5)) {
    await pause();
    all += 1;
    const { inline, offsetOf } = read(state, 0, doc.length);
    const before = inline.text.slice(0, offsetOf(from)).replace(/[^a-z]/g, "").length;
    const count = inline.text.slice(offsetOf(from), offsetOf(to)).replace(/[^a-z]/g, "").length;
    const wanted = letters(doc).slice(before, before + count).join(" ");
    const source = excerpt(state, from, to);
    const got = letters(`x ${source}`).slice(1).join(" ");
    if (got !== wanted) wrong.push(`${JSON.stringify(doc)} ${from}-${to} -> ${JSON.stringify(source)}: ${wanted} -> ${got}`);
  }
  report("copies", all, wrong);
}, 300_000);

it("dropped", async () => {
  const wrong: string[] = [];
  let all = 0;
  const pause = pauses(10_000);
  const targets = ["bc de", "b **cd** e", "b *c `d` e* f", "b [cd](v) e", "**b**c"].map((doc) => ({ doc, state: stateOf(doc), all: letters(doc) }));
  for (const { doc, state, from, to } of selections(4)) {
    await pause();
    const piece = styledExcerpt(state, from, to)!;
    const own = [...piece.text].flatMap((char, at) => (/[a-z]/.test(char) ? [piece.covers.filter((cover) => cover.from <= at && at < cover.to).map(({ style }) => style.name)] : []));
    for (const target of targets) {
      const { spans } = read(target.state, 0, target.doc.length);
      for (let at = 0; at <= target.doc.length; at++) {
        if (spans.some((span) => (span.from < at && at < span.textFrom) || (span.textTo < at && at < span.to))) continue;
        all += 1;
        const dropped = dropStyled(target.state, at, piece);
        if (!dropped) {
          wrong.push(`${JSON.stringify(piece.text)} of ${JSON.stringify(doc)} at ${at} of ${JSON.stringify(target.doc)}: no way`);
          continue;
        }
        const { from: start, to: end, insert } = dropped.change;
        const after = target.doc.slice(0, start) + insert + target.doc.slice(end);
        const got = letters(after);
        const index = got.length - target.all.length - own.length === 0 ? letters(target.doc).findIndex((letter, i) => letter !== got[i]) : -2;
        const first = index === -1 ? target.all.length : index;
        // The letters of the target, in order, with the piece somewhere in them.
        const isKept = index !== -2 && Array.from({ length: first + 1 }, (_, i) => i).some((i) => [...got.slice(0, i), ...got.slice(i + own.length)].join(" ") === target.all.join(" ") && own.every((styles, k) => got[i + k].includes("InlineCode") || styles.every((style) => got[i + k].includes(style))));
        if (!isKept) wrong.push(`${JSON.stringify(piece.text)} of ${JSON.stringify(doc)} at ${at} of ${JSON.stringify(target.doc)} -> ${JSON.stringify(after)}: ${got.join(" ")}`);
      }
    }
  }
  report("drops", all, wrong);
}, 300_000);
