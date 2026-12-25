// @vitest-environment jsdom
/**
 * Whole notes under the editor's own commands. Every letter in a note is a
 * different one, so each can be followed through an edit by the parser's tree
 * and the drawn page alone, without the code that made the edit.
 */

import { history, undo } from "@codemirror/commands";
import { StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import { treeAt } from "../core/treeAt";
import { footnoteExtension, highlightExtension, mathExtension, wikilinkExtension } from "../extensions";
import { formatCommands } from "../format/formatCommands";
import { mount, paste, press, type, unmount } from "../lineKeys/drive";

vi.setConfig({ testTimeout: 180_000 });

const MODULES = [highlightExtension, footnoteExtension, wikilinkExtension, mathExtension];

const BLOCKS = [
  "ab cd",
  "a**bc**d",
  "a **b*cd*e** f",
  "`ab`**cd**",
  "~~abc~~d",
  "a [bc](u) d",
  "`a`**[b](u)**c",
  "**a.b**c",
  "a [[NN|bc]] d",
  "a $b$ c",
  'a <U X="u">b</U> c',
  "a <!-- u --> b",
  "# a **bc** d",
  "- a **bc**\n- d",
  "> a *bc*\n> d",
  "a | b\n--|--\nc | **d**",
  "| a | b |\n| - | - |\n| *c* | d |",
  "```\nab\n```",
];

const STYLES: ReadonlySet<string> = new Set(["StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode", "FencedCode", "Link"]);
const COMMANDS = { StrongEmphasis: formatCommands.toggleBold, Emphasis: formatCommands.toggleItalic, InlineCode: formatCommands.toggleInlineCode };
const EDITS: Record<string, (view: EditorView) => void> = {
  "Backspace": (view) => void press(view, "Backspace"),
  "typing": (view) => type(view, "7"),
  "pasting bold": (view) => paste(view, { text: "**7**" }),
  "Enter": (view) => void press(view, "Enter"),
};

interface Letters {
  /** Each letter's styles. */
  styles: Map<string, string>;
  /** What is drawn, white space and bullets apart. */
  drawn: string;
}

function lettersOf(view: EditorView, skip = ""): Letters {
  const styles = new Map<string, string>();
  const doc = view.state.doc.toString();
  const tree = treeAt(view.state, doc.length);
  for (let at = 0; at < doc.length; at++) {
    if (!/[a-t]/.test(doc[at])) continue;
    const names = new Set<string>();
    for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) if (STYLES.has(node.name) && node.name !== skip) names.add(node.name);
    styles.set(doc[at], [...names].sort().join("+"));
  }
  return { styles, drawn: (view.contentDOM.textContent ?? "").replace(/[•\s\u200b\ufeff]/g, "") };
}

/** The notes: `BLOCKS` one by one, and each in front of each. */
function* notes(): Generator<string> {
  yield* BLOCKS;
  for (const first of BLOCKS) for (const second of BLOCKS) yield `${first}\n\n${second}`;
}

/** A selection ends beside a table, a formula and never inside one: each is
 *  drawn as one thing. The buttons take a selection from a cell too. */
const isDrawnWhole = (doc: string, from: number, last: number): boolean => {
  const lines = [from, last].map((at) => doc.slice(doc.lastIndexOf("\n", at) + 1, (doc.indexOf("\n", at) + 1 || doc.length + 1) - 1));
  return lines.some((line) => line.includes(" | ")) || (doc[from - 1] === "$" && from === last);
};

/** `note` with a letter of its own at each place a single letter stands. */
function distinct(note: string): { doc: string; places: number[] } {
  let next = 0;
  const places: number[] = [];
  const doc = [...note]
    .map((char, at) => {
      if (!/[a-f]/.test(char)) return char;
      places.push(at);
      return String.fromCharCode(97 + next++);
    })
    .join("");
  return { doc, places };
}

function everyNote(run: (view: EditorView) => void, judge: (before: Letters, after: Letters, taken: ReadonlySet<string>) => string | null, { skip = "", inWholes = false } = {}): void {
  const wrong: string[] = [];
  let all = 0;
  for (const note of notes()) {
    const { doc, places } = distinct(note);
    const isPair = !BLOCKS.includes(note);
    const split = note.indexOf("\n\n");
    for (const from of places) {
      for (const last of places) {
        if (last < from || (isPair && !(from < split && last > split))) continue;
        if (!inWholes && isDrawnWhole(doc, from, last)) continue;
        all += 1;
        const marked = `${doc.slice(0, from)}«${doc.slice(from, last + 1)}»${doc.slice(last + 1)}`;
        const view = mount(marked, MODULES);
        try {
          view.dispatch({ effects: StateEffect.appendConfig.of(history()) });
          const before = lettersOf(view, skip);
          run(view);
          const after = view.state.doc.toString();
          const problem = after === doc ? null : judge(before, lettersOf(view, skip), new Set(doc.slice(from, last + 1)));
          if (problem) wrong.push(`${JSON.stringify(marked)} -> ${JSON.stringify(after)}: ${problem}`);
          while (undo(view));
          if (view.state.doc.toString() !== doc) wrong.push(`${JSON.stringify(marked)}: undo gives ${JSON.stringify(view.state.doc.toString())}`);
        } catch (error) {
          wrong.push(`${JSON.stringify(marked)}: ${String(error)}`);
        } finally {
          unmount(view);
        }
      }
    }
  }
  console.info(`LAW notes: ${all} edits, ${wrong.length} wrong`);
  expect(`${wrong.length} wrong\n${wrong.slice(0, 40).join("\n")}`).toBe("0 wrong\n");
}

const changed = (before: Letters, after: Letters, letters: Iterable<string>): string | null => {
  for (const letter of letters) {
    if (!after.styles.has(letter)) return `${letter} is gone`;
    if (after.styles.get(letter) !== before.styles.get(letter)) return `${letter} was ${before.styles.get(letter)}, is ${after.styles.get(letter)}`;
  }
  return null;
};

const signs = (drawn: string): string => drawn.replace(/[\w]/g, "").split("").sort().join("");

describe.each(Object.entries(COMMANDS))("%s on a selection of a note", (name, command) => {
  it("changes that style alone, and nothing that is drawn", () => {
    everyNote(
      (view) => void command(view),
      (before, after) => (after.drawn === before.drawn ? null : `drawn ${after.drawn}`) ?? changed(before, after, before.styles.keys()),
      { skip: name, inWholes: true },
    );
  });
});

describe.each(Object.entries(EDITS))("%s over a selection of a note", (_name, edit) => {
  it("leaves the letters around it in their styles, and shows no marker", () => {
    everyNote(edit, (before, after, taken) => {
      const [first] = taken;
      // In code a marker is text.
      const put = edit === EDITS["pasting bold"] && /InlineCode|FencedCode/.test(before.styles.get(first)!) ? 4 : 0;
      const [had, has] = [signs(before.drawn).length + put, signs(after.drawn).length];
      if (has > had) return `drawn ${after.drawn}`;
      // A sign that was text may find its pair, as when it is typed.
      if (has < had) return null;
      return changed(before, after, [...before.styles.keys()].filter((letter) => !taken.has(letter)));
    });
  });
});
