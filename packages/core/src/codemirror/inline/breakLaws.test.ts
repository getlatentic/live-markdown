// @vitest-environment jsdom
/** A line break anywhere in any short note keeps every letter and its
 *  styles, and shows no marker. */

import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { hidesMarkers } from "../core/markersHidden";
import { editorDialect } from "../editorDialect";
import { lineBreakSite } from "../interaction/lineBreak";
import { breakStyled } from "./break";
import { read } from "./read";

const GRAMMAR = markdown({ base: markdownLanguage, extensions: [...editorDialect] });
const MARKS = ["a", " ", ".", "**", "*", "_", "`"];
const LINKS = ["a", " ", "**", "~~", "`", "[", "](u)"];

const stateOf = (doc: string) => EditorState.create({ doc, extensions: [GRAMMAR, hidesMarkers.of(true)] });

function* words(parts: readonly string[], length: number): Generator<string> {
  if (length === 0) return void (yield "");
  for (const rest of words(parts, length - 1)) for (const part of parts) yield rest + part;
}

/** Each character a reader sees, a letter with the styles it is in. A sign
 *  may lose a style that could not be written on it. */
function letters(doc: string): string[] {
  const state = stateOf(doc);
  const { text, covers } = read(state, 0, state.doc.length).inline;
  const seen: string[] = [];
  for (let at = 0; at < text.length; at++) {
    if (/[\s#\\]/.test(text[at])) continue;
    const styles = new Set(covers.filter(({ from, to }) => from <= at && at < to).map(({ style }) => style.name[0]));
    seen.push(text[at] + (/[a-z]/.test(text[at]) ? [...styles].sort().join("") : ""));
  }
  return seen;
}

/** Nothing of `before` is lost and no marker shows. Signs the reader saw may
 *  have become the markers they are written as, and given a style. */
function isKept(before: string[], after: string[]): boolean {
  let at = 0;
  for (const seen of before) {
    const now = after[at];
    if (now !== undefined && now[0] === seen[0] && [...seen.slice(1)].every((style) => now.includes(style, 1)) && (now === seen || after.length < before.length)) at += 1;
    else if (/[a-z]/.test(seen[0])) return false;
  }
  return at === after.length;
}

/** What a line starting so is, whatever the markers do. */
const STARTS_BLOCK = /^(?:[*_] |(?:[*_] *){3,}$|```|[*_]$)/;

describe("a break at every place in every note of 5 parts", () => {
  it.each([
    ["starts a new block", MARKS, "# x", "\n\n# ", true],
    ["stays in the paragraph", MARKS, "x", "\n", false],
    ["starts a new block", LINKS, "# x", "\n\n# ", true],
    ["stays in the paragraph", LINKS, "x", "\n", false],
  ])("%s: %j", (_name, parts, lead, between, newBlock) => {
    const wrong: string[] = [];
    let all = 0;
    for (const source of words(parts, 5)) {
      const doc = lead + source;
      const state = stateOf(doc);
      const before = letters(doc);
      const { spans } = read(state, 0, doc.length);
      const inMarker = (pos: number) => spans.some((span) => (span.from < pos && pos < span.textFrom) || (span.textTo < pos && pos < span.to));
      const carets = Array.from({ length: source.length + 1 }, (_, i) => lead.length + i).filter((pos) => !inMarker(pos));
      const sites = new Set(carets.map((pos) => lineBreakSite(state, pos)));
      for (const site of sites) {
        const cut = breakStyled(state, site, site, newBlock);
        const above = doc.slice(0, cut.from) + cut.before;
        const below = cut.after + doc.slice(cut.to);
        if (!newBlock && STARTS_BLOCK.test(below.trimStart())) continue;
        all += 1;
        const after = newBlock ? [...letters(above), ...letters(`# ${below}`)] : letters(above + between + below);
        if (!isKept(before, after)) wrong.push(`${JSON.stringify(doc)} at ${site}: ${JSON.stringify(above)} | ${JSON.stringify(below)}: ${before.join(" ")} -> ${after.join(" ")}`);
      }
    }
    console.info(`LAW break: ${all} breaks, ${wrong.length} wrong`);
    expect(`${wrong.length} wrong\n${wrong.slice(0, 30).join("\n")}`).toBe("0 wrong\n");
  }, 300_000);
});
