/**
 * Every way a person changes a note, and what each may change in it. A test
 * performs them all on every small note, and fails for an edit the editor
 * makes that is not named here (`actions.test.ts`, `everyAction.*.test.ts`).
 */

import type { EditorView } from "@codemirror/view";

import { blockCommands } from "../format/blockCommands";
import { formatCommands } from "../format/formatCommands";
import { putHtml } from "../html/putHtml";
import { putFormula } from "../math/formula";
import { deleteLineBackward, deleteLineForward, deleteWordBackward, deleteWordForward } from "../interaction/groupDelete";
import { type Chord, paste, press, type } from "../lineKeys/drive";
import { autocorrect, compose, copied, cut, drop, press as pressBound } from "./perform";

/** The letter an action puts in. No note has it. */
export const PUT = "X";

export interface Action {
  readonly name: string;
  readonly run: (view: EditorView) => void;
  /** The names (`userEvent`) its edits carry. With none, it is to leave the
   *  note as it is. */
  readonly events: readonly string[];
  /** The words that go: with text selected, that text; at a caret, what is
   *  beside it. */
  readonly takes: "nothing" | "selection" | "letter" | "word" | "line";
  /** How many {@link PUT} letters come. */
  readonly puts: number;
  /** What it does to text that stays. */
  readonly moves?: "lines" | "selection" | "letters";
  readonly copies?: boolean;
  /** Its markers are text: the fences it writes, or a marker pasted from
   *  elsewhere into the middle of a line. */
  readonly shows?: boolean;
  /** The caret goes on another line than the text behind it. */
  readonly opensLine?: boolean;
  /** What may read in another way on the lines the edit is on: the words'
   *  style, or the kind of line it is. Everything else reads as it did. */
  readonly restyles: "nothing" | "words" | "lines";
  /** It changes the marker of an item, or puts one in or takes it off. */
  readonly marksItems?: boolean;
  /** It puts an item, with all that is in it, in a quote or takes it out. */
  readonly quotes?: boolean;
  /** It puts an item, with all that is in it, in the item above. */
  readonly nests?: boolean;
  /** The items it puts in take in the text under them that is indented for
   *  them, so that one cut and pasted back has its own lines again. */
  readonly takesIn?: boolean;
  /** It works in code of a language that is loaded, which no small note has. */
  readonly isInCode?: boolean;
}

type Rest = Partial<Omit<Action, "name" | "run" | "events">>;

const action = (name: string, events: readonly string[], run: Action["run"], rest: Rest = {}): Action => ({ name, events, run, takes: "nothing", puts: 0, restyles: "nothing", ...rest });

const key = (name: string, chord: string | Chord, events: readonly string[], rest: Rest): Action => action(name, events, (view) => void press(view, chord), rest);

/** A key this editor takes from CodeMirror's names for it on a Mac. */
const bound = (name: string, events: readonly string[], rest: Rest): Action => action(name, events, (view) => pressBound(view, name), rest);

const DELETE = ["delete", "delete.backward", "delete.forward", "delete.dedent"];
const INPUT = ["input", "input.type"];
/** Enter on an empty item leaves the list. */
const BREAK = [...INPUT, "delete.dedent"];
const LINES = { restyles: "lines" } as const;

const keys: readonly Action[] = [
  key("Backspace", "Backspace", DELETE, { takes: "letter", ...LINES }),
  key("Delete", "Delete", DELETE, { takes: "letter", ...LINES }),
  action("Option-Backspace", DELETE, (view) => void deleteWordBackward(view), { takes: "word", ...LINES }),
  action("Option-Delete", DELETE, (view) => void deleteWordForward(view), { takes: "word", ...LINES }),
  action("Cmd-Backspace", DELETE, (view) => void deleteLineBackward(view), { takes: "line", ...LINES }),
  action("Cmd-Delete", DELETE, (view) => void deleteLineForward(view), { takes: "line", ...LINES }),
  key("Enter", "Enter", BREAK, { takes: "selection", ...LINES }),
  key("Shift-Enter", { key: "Enter", shift: true }, INPUT, { takes: "selection", ...LINES }),
  key("Tab", "Tab", INPUT, { nests: true, ...LINES }),
  key("Shift-Tab", { key: "Tab", shift: true }, DELETE, LINES),
  bound("Alt-ArrowUp", ["move.line"], { moves: "lines" }),
  bound("Alt-ArrowDown", ["move.line"], { moves: "lines" }),
  bound("Alt-Shift-ArrowUp", ["input.copyline"], { copies: true }),
  bound("Alt-Shift-ArrowDown", ["input.copyline"], { copies: true }),
  bound("Ctrl-h", DELETE, { takes: "letter", ...LINES }),
  bound("Ctrl-d", DELETE, { takes: "letter", ...LINES }),
  bound("Ctrl-k", DELETE, { takes: "line", ...LINES }),
  bound("Ctrl-Alt-h", DELETE, { takes: "word", ...LINES }),
  bound("Shift-Backspace", DELETE, { takes: "letter", ...LINES }),
  bound("Mod-]", INPUT, LINES),
  bound("Mod-[", DELETE, LINES),
  bound("Mod-Shift-k", DELETE, { takes: "line", ...LINES }),
  bound("Mod-Enter", BREAK, { opensLine: true, ...LINES }),
  bound("Ctrl-o", BREAK, { takes: "selection", opensLine: true, ...LINES }),
  bound("Mod-/", ["input"], { isInCode: true }),
  bound("Ctrl-A", ["input"], { isInCode: true }),
  bound("Alt-Mod-\\", ["indent"], { isInCode: true }),
  bound("Ctrl-t", ["move.character"], { moves: "letters", restyles: "words" }),
];

const typed: readonly Action[] = [
  action("a letter", INPUT, (view) => type(view, PUT), { takes: "selection", puts: 1, ...LINES }),
  ...["-", "+", "#"].map((sign) =>
    // A marker, till the letter makes it text.
    action(`${sign}, then a letter`, INPUT, (view) => [sign, PUT].forEach((key) => type(view, key)), { takes: "selection", puts: 1, shows: true, takesIn: true, ...LINES }),
  ),
  action("a letter from an input method", ["input.type.compose", ...DELETE], (view) => compose(view, PUT), { takes: "selection", puts: 1, ...LINES }),
  action("a word put right", ["input.type"], (view) => autocorrect(view, PUT), { takes: "word", puts: 1, ...LINES }),
];

const clipboard: readonly Action[] = [
  action("cut", ["delete.cut"], cut, { takes: "selection", ...LINES }),
  action("cut, and paste back", ["delete.cut", "input.paste"], (view) => paste(view, cut(view)), LINES),
  action("copy, and paste over it", [], (view) => paste(view, copied(view))),
  action("paste a word", ["input.paste"], (view) => paste(view, { text: PUT }), { takes: "selection", puts: 1, ...LINES }),
  action("paste bold", ["input.paste"], (view) => paste(view, { text: `**${PUT}**` }), { takes: "selection", puts: 1, ...LINES }),
  action("paste two lines", ["input.paste"], (view) => paste(view, { text: `${PUT}\n${PUT}` }), { takes: "selection", puts: 2, ...LINES }),
  action("paste an item", ["input.paste"], (view) => paste(view, { text: `- ${PUT}` }), { takes: "selection", puts: 1, shows: true, takesIn: true, ...LINES }),
  action("paste a page's list", ["input.paste"], (view) => paste(view, { text: `${PUT}\n${PUT}`, html: `<ul><li>${PUT}</li><li>${PUT}</li></ul>` }), { takes: "selection", puts: 2, takesIn: true, ...LINES }),
  action("drop at the start", ["move.drop"], (view) => drop(view, "start"), { moves: "selection", ...LINES }),
  action("drop at the end", ["move.drop"], (view) => drop(view, "end"), { moves: "selection", ...LINES }),
];

/** Names of edits no action above makes yet, and what makes them. */
export const NOT_PERFORMED: Readonly<Record<string, string>> = {
  "input.table.cell": "typing in a cell of a table, which has an editor of its own",
  "input.table.structure": "the menu of a table's rows and columns",
  "delete.table.cells": "Backspace over selected cells",
  "input.code.language": "the language menu of a code block",
  "input.replace.image": "the menu of an image",
  "input.paste.image": "an image pasted or dropped",
  "delete.image": "the menu of an image",
  "input.paste.verbatim": "the paste that takes no markdown, which shows its markers",
  "input.drop": "text dragged in from another app",
  "input.type.compose.start": "the first of an input method's edits, sent by the browser",
};

const buttons: readonly Action[] = [
  ...Object.entries(formatCommands).map(([name, command]) =>
    action(name, ["input.format.wrap", "input.format.unwrap", "select.format"], (view) => void command(view), { restyles: "words" }),
  ),
  ...Object.entries(blockCommands).map(([name, command]) =>
    action(name, ["input.format.heading", "input.format.list", "input.format.task", "input.format.blockquote", "input.format.code-block", "input.format.table", "input.format.divider", "input.format.diagram", "input.format.form"], (view) => void command(view), { ...LINES, shows: name.endsWith("CodeBlock"), opensLine: /^insert|CodeBlock$/.test(name), marksItems: /List$|quote$/.test(name), quotes: name === "toggleBlockquote" }),
  ),
];

const formulas: readonly Action[] = [false, true].map((ownLine) =>
  action(ownLine ? "a formula on its own line" : "a formula in the text", ownLine ? ["input.format.math"] : ["input.paste"], (view) => void putFormula(view, { tex: "12", ownLine }), { ...LINES, opensLine: ownLine }),
);

const html: readonly Action[] = [
  action("HTML", ["input.format.html"], (view) => void putHtml(view, "<p>12</p>\n<p>34</p>"), { ...LINES, opensLine: true }),
];

export const ACTIONS: readonly Action[] = [...keys, ...typed, ...clipboard, ...buttons, ...formulas, ...html];
