// @vitest-environment jsdom
/** Every letter's styles after every edit and every toggle of a style in
 *  every short note: a letter the edit does not touch keeps its own. */

import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { editorDialect } from "../editorDialect";
import { checked } from "./checked";
import { type Inline, replaced, type Style } from "./model";
import { read } from "./read";
import { hasStyle, withoutStyle, withStyle } from "./style";

const GRAMMAR = markdown({ base: markdownLanguage, extensions: [...editorDialect] });
const LEAD = "x ";
function readText(source: string): Inline {
  const state = EditorState.create({ doc: LEAD + source, extensions: GRAMMAR });
  return read(state, LEAD.length, state.doc.length).inline;
}

const PARTS = ["a", " ", "**", "*", "`", "[", "](u)"];
function* words(length: number): Generator<string> {
  if (length === 0) return void (yield "");
  for (const rest of words(length - 1)) for (const part of PARTS) yield rest + part;
}

/** Each character with the names of its styles. */
const letters = ({ text, covers }: Inline): string[] =>
  [...text].map((char, at) => [char, ...[...new Set(covers.filter(({ from, to }) => from <= at && at < to).map(({ style }) => style.name))].sort()].join("/"));

const nests = ({ covers }: Inline): boolean =>
  covers.every((a, i) => covers.every((b, j) => i >= j || a.to <= b.from || b.to <= a.from || (a.from <= b.from && b.to <= a.to)));

const STYLES: Style[] = [
  { name: "StrongEmphasis", open: "**", close: "**" },
  { name: "Emphasis", open: "*", close: "*" },
  { name: "InlineCode", open: "`", close: "`" },
];

const NO_WAY = "no way to write it";

function everySelection(length: number, check: (source: string, styled: Inline, from: number, to: number) => string | null, unwritten: readonly string[] = []): void {
  const wrong: string[] = [];
  let all = 0;
  for (const source of words(length)) {
    const styled = readText(source);
    for (let from = 0; from < styled.text.length; from++) {
      for (let to = from + 1; to <= styled.text.length; to++) {
        all += 1;
        const problem = check(source, styled, from, to);
        const edit = `${JSON.stringify(source)} ${from}-${to}`;
        if (unwritten.includes(edit) !== (problem === NO_WAY)) wrong.push(`${edit}: ${problem ?? "is written"}`);
        else if (problem && problem !== NO_WAY) wrong.push(`${edit}: ${problem}`);
      }
    }
  }
  console.info(`LAW styles: ${all} edits, ${wrong.length} wrong`);
  expect(`${wrong.length} wrong\n${wrong.slice(0, 25).join("\n")}`).toBe("0 wrong\n");
}

describe("the styles of the letters an edit leaves", () => {
  it("stay as they were", () => {
    everySelection(5, (_source, styled, from, to) => {
      const edited = replaced(styled, from, to, "");
      const [before, after] = [letters(styled), letters(edited)];
      const wanted = [...before.slice(0, from), ...before.slice(to)];
      return after.join(" ") === wanted.join(" ") && nests(edited) ? null : `${wanted.join(" ")} -> ${after.join(" ")}`;
    });
  });
});

/** Bold and italic that cross inside a word. No markers say it: every run of
 *  up to five `*` and `_` between the letters was tried. */
const CROSSING = ["**a*bc*d** 0-2 StrongEmphasis", "*a**bc**d* 0-2 Emphasis"];

/** Bold and italic end at a letter only behind a letter: not between code or
 *  a link and a letter that touches it. */
const AGAINST_A_LETTER: Record<string, string[]> = {
  StrongEmphasis: ['"a`a`" 1-2', '"a`](u)`" 1-5', '"a[a](u)" 1-2', '"`a`a" 0-1', '"`](u)`a" 0-4', '"[a](u)a" 0-1'],
  Emphasis: ['"a`a`" 1-2', '"a`](u)`" 1-5', '"a[a](u)" 1-2', '"`a`a" 0-1', '"`](u)`a" 0-4', '"[a](u)a" 0-1'],
  InlineCode: ['"a**a**" 1-2', '"a*a*" 1-2', '"**a**a" 0-1', '"*a*a" 0-1'],
};

it("comes off, and goes on again, any part of bold and italic text", () => {
  const wrong: string[] = [];
  for (const source of ["***abcd***", "**a*bc*d**", "*a**bc**d*", "***ab*cd**", "***ab**cd*", "**ab***cd*", "**a** *b* ***c***"]) {
    const styled = readText(source);
    for (const { name, ...style } of STYLES) {
      for (let from = 0; from < styled.text.length; from++) {
        for (let to = from + 1; to <= styled.text.length; to++) {
          for (const edited of [withoutStyle(styled, from, to, name), withStyle(styled, from, to, { name, ...style })]) {
            if (!checked(edited, readText)) wrong.push(`${source} ${from}-${to} ${name}`);
          }
        }
      }
    }
  }
  expect(wrong.filter((edit) => !edit.endsWith("InlineCode"))).toEqual(CROSSING);
  // Code cuts what it stands in, and italic ends against the letter beside it.
  expect(wrong.filter((edit) => edit.endsWith("InlineCode"))).toHaveLength(14);
});

describe.each(STYLES)("$name on a selection", (style) => {
  it("changes that style on those letters and nothing else", () => {
    everySelection(4, (_source, styled, from, to) => {
      const on = !hasStyle(styled, from, to, style.name);
      const edited = on ? withStyle(styled, from, to, style) : withoutStyle(styled, from, to, style.name);
      const others = (all: string[]) => all.map((letter) => letter.split("/").filter((part) => part !== style.name).join("/")).join(" ");
      if (others(letters(edited)) !== others(letters(styled)) || !nests(edited)) return `others: ${letters(styled).join(" ")} -> ${letters(edited).join(" ")}`;
      const own = letters(edited).map((letter) => letter.includes(`/${style.name}`));
      const had = letters(styled).map((letter) => letter.includes(`/${style.name}`));
      const inPartOfCode = (at: number) => styled.covers.some((cover) => cover.style.name === "InlineCode" && cover.from <= at && at < cover.to && !(from <= cover.from && cover.to <= to));
      const isRight = own.every((now, at) => now === (from <= at && at < to && !(on && style.name !== "InlineCode" && inPartOfCode(at)) ? on : had[at]));
      if (!isRight) return `${on ? "on" : "off"}: ${letters(styled).join(" ")} -> ${letters(edited).join(" ")}`;
      return checked(edited, readText) ? null : NO_WAY;
    }, AGAINST_A_LETTER[style.name]);
  });
});
