/**
 * Whole notes under the editor's own commands. Every letter in a note is a
 * different one, so each can be followed through an edit by the parser's tree
 * and the drawn page alone, without the code that made the edit.
 */

import { history, undo } from "@codemirror/commands";
import { StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { parseWhole } from "../core/editorTestHarness";
import { treeAt } from "../core/treeAt";
import { footnoteExtension, highlightExtension, mathExtension, wikilinkExtension } from "../extensions";
import { mount, unmount } from "../lineKeys/drive";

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

export interface Letters {
  doc: string;
  /** Each letter's styles, without the one that is `skip`ped. */
  styles: Map<string, string>;
  /** The letters that have that one. */
  own: Set<string>;
  /** What is drawn, white space and bullets apart. */
  drawn: string;
}

function lettersOf(view: EditorView, skip = ""): Letters {
  const styles = new Map<string, string>();
  const own = new Set<string>();
  const doc = view.state.doc.toString();
  const tree = treeAt(view.state, doc.length);
  for (let at = 0; at < doc.length; at++) {
    if (!/[a-t]/.test(doc[at])) continue;
    const names = new Set<string>();
    for (let node = tree.resolveInner(at, 1); node.parent; node = node.parent) if (STYLES.has(node.name)) names.add(node.name);
    if (names.delete(skip)) own.add(doc[at]);
    styles.set(doc[at], [...names].sort().join("+"));
  }
  return { doc, styles, own, drawn: (view.contentDOM.textContent ?? "").replace(/[•\s\u200b\ufeff]/g, "") };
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

/** `run` on every selection of every note, in one editor for a note, which
 *  undo brings back to it. `still` are those it left as they were. */
export function everyNote(run: (view: EditorView) => void, judge: (before: Letters, after: Letters, taken: ReadonlySet<string>) => string | null, { skip = "", inWholes = false } = {}): { wrong: string[]; all: number; still: string[] } {
  const wrong: string[] = [];
  let all = 0;
  const still: string[] = [];
  const open = (doc: string): EditorView => {
    const view = mount(`${doc}‸`, MODULES);
    view.dispatch({ effects: StateEffect.appendConfig.of(history()) });
    return view;
  };
  for (const note of notes()) {
    const { doc, places } = distinct(note);
    const isPair = !BLOCKS.includes(note);
    const split = note.indexOf("\n\n");
    let view = open(doc);
    for (const from of places) {
      for (const last of places) {
        if (last < from || (isPair && !(from < split && last > split))) continue;
        if (!inWholes && isDrawnWhole(doc, from, last)) continue;
        all += 1;
        const marked = JSON.stringify(`${doc.slice(0, from)}«${doc.slice(from, last + 1)}»${doc.slice(last + 1)}`);
        try {
          view.dispatch({ selection: { anchor: from, head: last + 1 } });
          const before = lettersOf(view, skip);
          run(view);
          const after = view.state.doc.toString();
          if (after === doc) {
            still.push(marked);
            continue;
          }
          parseWhole(view);
          const problem = judge(before, lettersOf(view, skip), new Set(doc.slice(from, last + 1)));
          if (problem) wrong.push(`${marked} -> ${JSON.stringify(after)}: ${problem}`);
          while (undo(view));
          parseWhole(view);
          if (view.state.doc.toString() === doc) continue;
          wrong.push(`${marked}: undo gives ${JSON.stringify(view.state.doc.toString())}`);
        } catch (error) {
          wrong.push(`${marked}: ${String(error)}`);
        }
        unmount(view);
        view = open(doc);
      }
    }
    unmount(view);
  }
  return { wrong: wrong.slice(0, 40), all, still };
}

/** What became of `letters`, where it is not what they were. */
export const changed = (before: Letters, after: Letters, letters: Iterable<string>): string | null => {
  for (const letter of letters) {
    if (!after.styles.has(letter)) return `${letter} is gone`;
    if (after.styles.get(letter) !== before.styles.get(letter)) return `${letter} was ${before.styles.get(letter)}, is ${after.styles.get(letter)}`;
  }
  return null;
};
