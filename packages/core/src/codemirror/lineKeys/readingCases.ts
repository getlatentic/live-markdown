/**
 * Generated documents with a caret and a line key, and what pressing the
 * key leaves for `readingCheck.ts` to judge. Tests only; needs a DOM.
 */

import { type ChangeSet, StateEffect, type Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import fc from "fast-check";

import { CARET, type Chord, marked, mount, press, unmount } from "./drive";
import { type KeyRun, LINE_PREFIX, readingViolations, type Violation } from "./readingCheck";

const QUOTES = ["", "> ", "> > "];
const INDENTS = ["", "  ", "   ", "    ", "      "];
const MARKS = ["", "- ", "* ", "1. ", "2. ", "9. ", "10. ", "1) ", "- [ ] "];
const TEXTS = ["", "a", "bc"];

export const lineArb = fc.oneof(
  { weight: 8, arbitrary: fc.tuple(fc.constantFrom(...QUOTES), fc.constantFrom(...INDENTS), fc.constantFrom(...MARKS), fc.constantFrom(...TEXTS)).map((parts) => parts.join("")) },
  { weight: 2, arbitrary: fc.constantFrom("", ">", "```") },
);

const KEYS: readonly (string | Chord)[] = ["Enter", "Backspace", "Delete", "Tab", { key: "Tab", shift: true }];

/** A document of 2 to 7 lines, a caret in it, and a key. */
export const caseArb = fc
  .tuple(fc.array(lineArb, { minLength: 2, maxLength: 7 }), fc.nat(), fc.double({ min: 0, max: 1, noNaN: true }), fc.constantFrom(...KEYS))
  .map(([lines, at, where, key]) => {
    const n = at % lines.length;
    const column = Math.round(where * lines[n].length);
    const marked = lines.map((line, i) => (i === n ? line.slice(0, column) + CARET + line.slice(column) : line)).join("\n");
    return { marked, key };
  });

export const keyName = (key: string | Chord) => (typeof key === "string" ? key : `${key.shift ? "Shift-" : ""}${key.key}`);


/** Whether the key is a line key where the caret stands: Backspace at a
 *  line's start or its text's start, Delete at its end. Elsewhere they
 *  delete a character, which is the writer's own edit. */
function isLineKey(line: string, column: number, key: string): boolean {
  if (key === "Backspace") return column === 0 || column === LINE_PREFIX.exec(line)![0].length;
  if (key === "Delete") return column === line.length;
  return true;
}

/** The lines a key acts on, from 1: the caret's line, and the line
 *  Backspace joins it to above or Delete joins to it from below, when the
 *  change deletes the line break between them. */
function ownLines(doc: Text, changes: ChangeSet, caretLine: number, key: string): { from: number; to: number } {
  const breakGone = (at: number) => {
    let gone = false;
    changes.iterChangedRanges((fromA, toA) => {
      if (fromA <= at && toA > at) gone = true;
    });
    return gone;
  };
  const line = doc.line(caretLine);
  const from = key === "Backspace" && caretLine > 1 && breakGone(line.from - 1) ? caretLine - 1 : caretLine;
  const to = key === "Delete" && caretLine < doc.lines && breakGone(line.to) ? caretLine + 1 : caretLine;
  return { from, to };
}

/** The key acts on a fence's line, whose code changes with it. */
function touchesFence(before: string, own: { from: number; to: number }): boolean {
  return before.split("\n").slice(own.from - 1, own.to).some((line) => /^[ \t>]*```/.test(line));
}

/** Press the key and check what it left. */
export function check(markedDoc: string, key: string | Chord): { after: string; violations: Violation[] } {
  const view = mount(markedDoc);
  try {
    const before = view.state.doc.toString();
    const caret = view.state.selection.main.head;
    const line = view.state.doc.lineAt(caret);
    const name = keyName(key);
    if (!isLineKey(line.text, caret - line.from, name)) return { after: markedDoc, violations: [] };
    const start = view.state;
    let changes: ChangeSet | null = null;
    view.dispatch({ effects: StateEffect.appendConfig.of(EditorView.updateListener.of((update) => {
      if (update.docChanged) changes = changes ? changes.compose(update.changes) : update.changes;
    })) });
    press(view, key);
    const after = view.state.doc.toString();
    if (!changes) return { after: marked(view), violations: [] };
    const own = ownLines(start.doc, changes, line.number, name);
    const run: KeyRun = { before, after, changes, own, moves: name.endsWith("Tab"), onFence: touchesFence(before, own) };
    return { after: marked(view), violations: readingViolations(run) };
  } finally {
    unmount(view);
  }
}
