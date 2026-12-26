// @vitest-environment jsdom
/** Bold, italic and code on every selection of whole notes. */

import { describe, expect, it, vi } from "vitest";

import { formatCommands } from "../format/formatCommands";
import { changed, everyNote, type Letters } from "./noteLaws";

vi.setConfig({ testTimeout: 180_000 });

const COMMANDS = { StrongEmphasis: formatCommands.toggleBold, Emphasis: formatCommands.toggleItalic, InlineCode: formatCommands.toggleInlineCode };

/** The selections of one block that a button leaves alone, and how many of two
 *  have such a one: a style that would end between a sign and a letter or
 *  cross another inside a word, which no markdown says, and a part of code or
 *  of a formula. */
const IN_ONE_PIECE = ["~~«abc»~~d", "~~a«bc»~~d", "~~ab«c»~~d", "a $«b»$ c"];
const IN_CODE = ["`«a»b`**cd**", "`a«b»`**cd**"];
const REFUSED: Record<string, { alone: string[]; inPairs: number }> = {
  StrongEmphasis: { alone: ["a **«b*c»d*e** f", ...IN_CODE, ...IN_ONE_PIECE], inPairs: 60 },
  Emphasis: { alone: ["a**b«c**d»", ...IN_CODE, ...IN_ONE_PIECE], inPairs: 125 },
  InlineCode: {
    alone: [
      ...["«a**bc»**d", "a**«b»c**d", "a**«bc»**d", "a**«bc**d»", "a**b«c»**d"],
      ...["«a **b*cd»*e** f", "a **«b*cd»*e** f", "a **b*«c»d*e** f", "a **b*«cd»*e** f", "a **b*«cd*e»** f", "a **b*«cd*e** f»", "a **b*c«d»*e** f"],
      ...["**«a.b»**c", "**a.«b»**c", ...IN_ONE_PIECE],
    ],
    inPairs: 362,
  },
};

/** The selected letters that can have the style. No style stands on a part of
 *  a formula, and code on none of one; bold and italic stand on no part of
 *  code. */
function open(name: string, { doc, styles }: Letters, taken: ReadonlySet<string>): string[] {
  const all = [...styles.keys()];
  const isCode = (letter: string | undefined) => letter !== undefined && /InlineCode/.test(styles.get(letter)!);
  const isCut = (letter: string): boolean => {
    if (/FencedCode/.test(styles.get(letter)!)) return true;
    const isAtEnd = letter === [...taken][0] || letter === [...taken].pop();
    if (doc[doc.indexOf(letter) - 1] === "$" && (isAtEnd || name === "InlineCode")) return true;
    if (name === "InlineCode") return false;
    for (const step of [-1, 1]) for (let at = all.indexOf(letter); isCode(all[at]); at += step) if (!taken.has(all[at])) return true;
    return false;
  };
  return all.filter((letter) => taken.has(letter) && !isCut(letter));
}

/** A letter that the button left without its style, or with it where it took
 *  it off, or that it was not to change. A block it left alone is `refused`. */
function misplaced(name: string, before: Letters, after: Letters, taken: ReadonlySet<string>, refused: () => void): string | null {
  const free = open(name, before, taken);
  const on = !free.every((letter) => before.own.has(letter));
  const blocks = after.doc.split("\n\n");
  const missed = [...before.styles.keys()].filter((letter) => after.own.has(letter) !== (free.includes(letter) ? on : before.own.has(letter)));
  const left = missed.filter((letter) => before.doc.split("\n\n").some((block, i) => block.includes(letter) && block === blocks[i]));
  if (left.length > 0) refused();
  return missed.length > left.length ? `misplaced on ${missed.filter((letter) => !left.includes(letter)).join("")}` : null;
}

describe.each(Object.entries(COMMANDS))("%s on a selection of a note", (name, command) => {
  it("changes that style on those letters alone, and nothing that is drawn", () => {
    let inPairs = 0;
    const { wrong, all, still } = everyNote(
      (view) => void command(view),
      (before, after, taken) =>
        (after.drawn === before.drawn ? null : `drawn ${after.drawn}`) ?? changed(before, after, before.styles.keys()) ?? misplaced(name, before, after, taken, () => (inPairs += 1)),
      { skip: name, inWholes: true },
    );
    const alone = still.map((note) => JSON.parse(note) as string).filter((note) => !note.includes("\n\n") && !note.includes("```"));
    expect({ wrong, all }).toEqual({ wrong: [], all: 4517 });
    expect({ alone: alone.sort(), inPairs }).toEqual({ ...REFUSED[name], alone: [...REFUSED[name].alone].sort() });
  });
});
