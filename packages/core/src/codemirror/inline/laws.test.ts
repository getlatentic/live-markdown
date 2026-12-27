// @vitest-environment jsdom
/**
 * The laws of styled text, on every short text there is over a small
 * alphabet, read by the parser the editor uses:
 *
 *   print(read(note)) = note          a note nobody edits stays as written
 *   read(print(styled)) = styled      no marker shows, no style moves
 *   read(edit(note)) = edit(read(note))
 *   settled(read(note)) = read(note)  what reads well is not written anew
 */

import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { editorDialect } from "../editorDialect";
import { checked } from "./checked";
import type { Cover, Inline } from "./model";
import { replaced } from "./model";
import { print, settled } from "./print";
import { read } from "./read";

const GRAMMAR = markdown({ base: markdownLanguage, extensions: [...editorDialect] });

/** Paragraph text: what stands in front keeps it from being a block. */
const LEAD = "x ";
function readText(source: string): Inline {
  const state = EditorState.create({ doc: LEAD + source, extensions: GRAMMAR });
  return read(state, LEAD.length, state.doc.length).inline;
}

const shape = ({ text, covers }: Inline): string =>
  `${text} ${covers.map(({ style, from, to }) => `${style.name}${from}-${to}`).sort().join(" ")}`;

function* words(alphabet: readonly string[], length: number): Generator<string> {
  if (length === 0) return void (yield "");
  for (const rest of words(alphabet, length - 1)) for (const part of alphabet) yield rest + part;
}

const STYLES = {
  bold: { name: "StrongEmphasis", open: "**", close: "**" },
  italic: { name: "Emphasis", open: "*", close: "*" },
  under: { name: "Emphasis", open: "_", close: "_" },
  struck: { name: "Strikethrough", open: "~~", close: "~~" },
  code: { name: "InlineCode", open: "`", close: "`" },
  link: { name: "Link", open: "[", close: "](u)" },
};

/** Every way to lay `styles` over a text of `length`, each once, nested. */
function* layouts(styles: readonly (keyof typeof STYLES)[], length: number, within: Cover[] = []): Generator<Cover[]> {
  if (styles.length === 0) return void (yield within);
  for (let from = 0; from < length; from++) {
    for (let to = from + 1; to <= length; to++) {
      // Two of a kind that touch are one.
      const own = STYLES[styles[0]].name;
      const apart = within.every((other) => other.style.name !== own || to < other.from || other.to < from);
      const nests = apart && within.every((outer) => (outer.from <= from && to <= outer.to) || to <= outer.from || outer.to <= from);
      if (nests) yield* layouts(styles.slice(1), length, [...within, { style: STYLES[styles[0]], from, to }]);
    }
  }
}

function report(wrong: string[]): void {
  expect(`${wrong.length} wrong\n${wrong.slice(0, 25).join("\n")}`).toBe("0 wrong\n");
}

describe("a note nobody edits", () => {
  it("is written back as it stands, with nothing to settle", () => {
    const wrong: string[] = [];
    for (const source of words(["a", " ", ".", "*", "**", "_", "`", "~~"], 5)) {
      const { source: back } = print(settled(readText(source)));
      if (back !== source) wrong.push(`${JSON.stringify(source)} -> ${JSON.stringify(back)}`);
    }
    report(wrong);
  });
});

describe("styled text", () => {
  it.each<[(keyof typeof STYLES)[]]>([[["bold"]], [["under"]], [["bold", "italic"]], [["italic", "bold"]], [["bold", "under"]], [["struck", "bold"]], [["bold", "struck"]], [["bold", "code"]], [["bold", "link"]], [["link", "bold"]], [["bold", "bold"]], [["code", "code"]]])(
    "is read as it is printed: %s",
    (styles) => {
      const wrong: string[] = [];
      for (const text of words(["a", " ", "."], 4)) {
        for (const covers of layouts(styles, text.length)) {
          const wanted = settled({ text, covers: [...covers].sort((a, b) => a.from - b.from || b.to - a.to), atoms: [] });
          const { source } = print(wanted);
          const got = shape(readText(source));
          if (got !== shape(wanted)) wrong.push(`${shape(wanted)} -> ${JSON.stringify(source)} -> ${got}`);
        }
      }
      report(wrong);
    },
  );
});

describe("an edit of the note", () => {
  const MARKS = ["a", " ", ".", "**", "*", "_", "`"];
  const LINKS = ["a", " ", "**", "~~", "`", "[", "](u)"];

  it.each([["", 5, MARKS], ["b", 4, MARKS], [".", 4, MARKS], ["", 5, LINKS], ["b", 4, LINKS], [".", 4, LINKS]] as const)("is the edit of its styled text: %j in place of every selection in every note of %i parts of %j", (insert, length, parts) => {
    const wrong: string[] = [];
    let plain = 0;
    let all = 0;
    for (const source of words(parts, length)) {
      const styled = readText(source);
      for (let from = 0; from < styled.text.length; from++) {
        for (let to = from + 1; to <= styled.text.length; to++) {
          all += 1;
          const edited = replaced(styled, from, to, insert);
          const written = checked(edited, readText);
          if (written === null) wrong.push(`${JSON.stringify(source)} ${from}-${to}: ${shape(edited)}`);
          else if (written.source === print(settled(edited)).source) plain += 1;
        }
      }
    }
    console.info(`LAW ${JSON.stringify(insert)}: ${all} edits, ${plain} as printed, ${wrong.length} with no way`);
    report(wrong);
  }, 300_000);
});
