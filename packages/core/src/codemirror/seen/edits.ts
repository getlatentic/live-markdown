/**
 * The edits a person makes with one key or button, and what each may change
 * in what the reader sees.
 */

import type { EditorView } from "@codemirror/view";

import { blockCommands } from "../format/blockCommands";
import { formatCommands } from "../format/formatCommands";
import { press, type } from "../lineKeys/drive";
import { isWithin } from "./seen";

export interface Edit {
  name: string;
  run: (view: EditorView) => void;
  /** Whether the text seen may go from `before` to `after`. */
  allows: (before: string, after: string) => boolean;
}

const TYPED = "Q";

const nothingChanges = (before: string, after: string): boolean => before === after;
const oneGoesAtMost = (before: string, after: string): boolean => before.length - after.length <= 1 && isWithin(after, before);
const theTypedLetterComes = (before: string, after: string): boolean =>
  after.length === before.length + 1 && after.includes(TYPED) && isWithin(before, after);

/** A code block shows its markers, and a table and a form draw text of their own. */
const { toggleCodeBlock: _code, insertCodeBlock: _newCode, insertTable: _table, insertDiagram: _diagram, insertForm: _form, ...lineCommands } = blockCommands;

const commands: Edit[] = Object.entries({ ...formatCommands, ...lineCommands }).map(([name, command]) => ({
  name,
  run: (view) => void command(view),
  allows: nothingChanges,
}));

const key = (name: string, chord: Parameters<typeof press>[1], allows: Edit["allows"]): Edit => ({ name, run: (view) => void press(view, chord), allows });

export const EDITS: readonly Edit[] = [
  ...commands,
  key("Enter", "Enter", nothingChanges),
  key("Shift-Enter", { key: "Enter", shift: true }, nothingChanges),
  key("Tab", "Tab", nothingChanges),
  key("Shift-Tab", { key: "Tab", shift: true }, nothingChanges),
  key("Backspace", "Backspace", oneGoesAtMost),
  key("Delete", "Delete", oneGoesAtMost),
  { name: "a letter", run: (view) => type(view, TYPED), allows: theTypedLetterComes },
  ...Object.entries(formatCommands).map(([name, command]) => ({
    name: `${name}, a letter`,
    run: (view: EditorView) => {
      command(view);
      type(view, TYPED);
    },
    allows: theTypedLetterComes,
  })),
];
