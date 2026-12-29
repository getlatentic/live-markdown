/**
 * Formulas as things a person puts in, picks and changes, with no `$` typed.
 * A `$` typed in the note can pair with any other on its line, so what is put
 * in is read back first: it goes in only where it is a formula, and where the
 * formulas beside it stay as they were.
 */

import { EditorSelection, type EditorState, type Line, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { AS_MARKDOWN } from "../clipboard/copiedFrom";
import { pasteText } from "../clipboard/pasteCopied";
import { docTree, inCode } from "../core/codeContext";
import { isDrawnLine } from "../core/drawnWholeLine";
import { textStartFrom } from "../core/textStart";
import { treeAt } from "../core/treeAt";
import { visitRange } from "../core/visitRange";
import { markersHidden } from "../core/markersHidden";
import { cellAround } from "../table/tableGeometry";
import { putBlock } from "../format/putBlock";
import { DISPLAY_LINE_RE, INLINE_MATH_RE, isLoneMark } from "./mathLines";
import { inProse, mathPlugin } from "./mathPlugin";
import { MathWidget } from "./mathWidget";

export interface FormulaText {
  /** The LaTeX, without the `$` around it. */
  readonly tex: string;
  /** Large, on a line of its own; not in the text. */
  readonly ownLine: boolean;
}

export interface Formula extends FormulaText {
  /** Where its source is in the note. */
  readonly from: number;
  readonly to: number;
}

/** The formula drawn over exactly `from` to `to`. */
export function formulaAt(state: EditorState, from: number, to: number): Formula | null {
  const found = formulaFrom(state, from);
  return found?.to === to ? found : null;
}

/** The formula drawn from `at` on. */
export function formulaFrom(state: EditorState, at: number): Formula | null {
  let found: Formula | null = null;
  state.field(mathPlugin, false)?.decorations.between(at, at, (from, to, { spec }) => {
    if (from === at && spec.widget instanceof MathWidget) found = { from, to, tex: spec.widget.tex, ownLine: spec.widget.displayMode };
  });
  return found;
}

interface Put {
  readonly spec: TransactionSpec;
  /** What is to be selected first, for an edit that goes over the selection. */
  readonly over?: { readonly anchor: number; readonly head: number };
}

const MATH = "input.format.math";

const BLANK_LINE = /^\s*$/;
/** A `%` that is not escaped: `\\\\` in front of it is the end of a line. */
const COMMENT = /(?<!\\)((?:\\\\)*)%.*$/gm;

/** In the text a formula is on one line, so a comment would take the rest of it. */
const inOneLine = (tex: string): string => tex.replace(COMMENT, "$1").replace(/\s*\n\s*/g, " ").trim();

const linesOf = (tex: string): string[] => tex.trim().split(/\r?\n/).filter((line) => !BLANK_LINE.test(line));

/** The sources a formula on its own line can have, the better one first: its
 *  own lines, or all of it on one, where a line of it would start code. */
function blockSources(tex: string, indent = ""): string[] {
  const lines = linesOf(tex);
  if (lines.length === 0 || lines.some(isLoneMark)) return [];
  const one = lines.length === 1 ? lines[0] : inOneLine(tex);
  return [["$$", ...lines, "$$"].map((line) => indent + line).join("\n"), `${indent}$$${one}$$`];
}

/** Whether `spec` makes one formula of `from` to `to`. Only its first and last
 *  line are read, not the whole note: `model/DrawnBlocks.lean` proves that what
 *  stands between empty lines leaves the rest drawn as it was. Below a `$$` that nothing closes a line of `$$` would
 *  close it, and only a formula on one line can go in. */
function isOneFormula(state: EditorState, spec: TransactionSpec, from: number, to: number): boolean {
  const unclosed = state.field(mathPlugin, false)?.unclosed ?? null;
  const after = state.update(spec).state;
  const [first, last] = [after.doc.lineAt(from), after.doc.lineAt(to)];
  const tree = treeAt(after, to);
  const isRead = ({ from, text }: Line): boolean => inProse(tree, from + text.indexOf("$"));
  if (first.number === last.number) return DISPLAY_LINE_RE.test(first.text) && isRead(first);
  const isUnderOpen = unclosed !== null && unclosed < from;
  return !isUnderOpen && [first, last].every((line) => isLoneMark(line.text) && isRead(line));
}

const formulasIn = (text: string): string[] => [...text.matchAll(INLINE_MATH_RE)].map((match) => match[1]);

/** The space on each side with which `$tex$` between `before` and `after` is a
 *  formula, and those beside it stay. */
function spacing(before: string, after: string, tex: string): [string, string] | null {
  const wanted = JSON.stringify([...formulasIn(before), tex, ...formulasIn(after)]);
  const ways: [string, string][] = [["", ""], [" ", ""], ["", " "], [" ", " "]];
  return ways.find(([left, right]) => JSON.stringify(formulasIn(`${before}${left}$${tex}$${right}${after}`)) === wanted) ?? null;
}

const isLiteral = (state: EditorState, from: number, to: number): boolean => inCode(docTree(state), from) || inCode(docTree(state), Math.max(from, to - 1));

/** How many styles the caret's line has. A sign that opens one in the middle
 *  of a word does not in front of a `$`. */
function stylesOn(state: EditorState): number {
  const line = state.doc.lineAt(state.selection.main.head);
  let count = 0;
  visitRange(docTree(state), line.from, line.to, ({ name }) => {
    if (/^(?:Strong)?Emphasis$|^Strikethrough$/.test(name)) count += 1;
    return true;
  });
  return count;
}

/** A formula in a cell of a table. A pipe would end the cell. */
function putInCell(state: EditorState, cell: { from: number; to: number }, tex: string, from: number, to: number): Put | null {
  if (to > cell.to) return null;
  const formula = tex.replace(/\\\|/g, "\\Vert ").replace(/\|/g, "\\vert ").trim();
  const space = spacing(state.sliceDoc(cell.from, from), state.sliceDoc(to, cell.to), formula);
  if (!space) return null;
  const before = `${space[0]}$${formula}$`;
  return { spec: { changes: { from, to, insert: before + space[1] }, selection: EditorSelection.cursor(from + before.length), userEvent: MATH } };
}

/** A formula in the text goes in as pasted markdown does, by the same rules:
 *  behind a line's marker, out of the way of a style, and off the lines of a
 *  drawn block. */
function putInText(state: EditorState, tex: string, from: number, to: number): Put | null {
  const line = state.doc.lineAt(from);
  if (tex === "" || to > line.to || isLiteral(state, from, to)) return null;
  const cell = markersHidden(state) ? cellAround(state, from) : null;
  if (cell) return putInCell(state, cell, tex, from, to);
  // Beside a drawn block it gets a line of its own.
  const space = isDrawnLine(state, line) ? ["", ""] : spacing(state.sliceDoc(line.from, from), state.sliceDoc(to, line.to), tex);
  if (!space) return null;
  const anchor = from === to ? Math.max(from, textStartFrom(state, from) ?? from) : from;
  const over = { anchor, head: Math.max(anchor, to) };
  const selected = state.update({ selection: over, filter: false }).state;
  const spec = pasteText(selected, `${space[0]}$${tex}$${space[1]}`, AS_MARKDOWN);
  const after = selected.update(spec).state;
  const isFormula = formulasIn(after.doc.lineAt(after.selection.main.head).text).includes(tex);
  return isFormula && stylesOn(after) >= stylesOn(selected) ? { spec, over } : null;
}

/** Puts the formula on a line of its own at `from`, in place of what is there to `to`. */
function putOnOwnLine(state: EditorState, tex: string, from: number, to: number): Put | null {
  const cut = state.changes({ from, to });
  const without = from === to ? state : state.update({ changes: cut }).state;
  for (const source of blockSources(tex)) {
    const put = putBlock(without, from, source);
    if (!put) return null;
    const end = put.start + source.length;
    const spec = { changes: cut.compose(without.changes(put.changes)), selection: EditorSelection.cursor(end), userEvent: MATH };
    if (isOneFormula(state, spec, put.start, end)) return { spec };
  }
  return null;
}

/** A formula drawn as a block changes where it stands, at its own indent. */
function changeBlock(state: EditorState, { from, to }: Formula, { tex, ownLine }: FormulaText): Put | null {
  const indent = /^\s*/.exec(state.doc.lineAt(from).text)![0];
  const specOf = (insert: string) => ({ changes: { from, to, insert }, selection: EditorSelection.cursor(from + insert.length), userEvent: MATH });
  if (!ownLine) {
    const text = inOneLine(tex);
    return spacing("", "", text) && { spec: specOf(`${indent}$${text}$`) };
  }
  const source = blockSources(tex, indent).find((text) => isOneFormula(state, specOf(text), from, from + text.length));
  return source === undefined ? null : { spec: specOf(source) };
}

function put(state: EditorState, text: FormulaText, from: number, to: number): Put | null {
  const old = formulaAt(state, from, to);
  if (old?.ownLine) return changeBlock(state, old, text);
  if (text.ownLine) return putOnOwnLine(state, text.tex, from, to);
  return putInText(state, inOneLine(text.tex), from, to);
}

/** Puts a formula in place of what is at `over`, or at the caret. False, and
 *  nothing is changed, where it would not be read as one. */
export function putFormula(view: EditorView, text: FormulaText, over?: { from: number; to: number }): boolean {
  if (view.state.readOnly) return false;
  const { from, to } = over ?? { from: view.state.selection.main.head, to: view.state.selection.main.head };
  const done = put(view.state, text, from, to);
  if (!done) return false;
  if (done.over) view.dispatch({ selection: done.over, filter: false });
  view.dispatch({ ...done.spec, scrollIntoView: true });
  return true;
}

/** What a formula asked for now starts from: the one that is selected, the
 *  words that are, or nothing at the caret. Words with a style or a link in
 *  them stay, as a formula has none. */
export function formulaToPut(state: EditorState): Formula {
  const { from, to, head } = state.selection.main;
  const selected = formulaAt(state, from, to);
  if (selected) return selected;
  const caret = { tex: "", ownLine: false, from: head, to: head };
  if (from === to || state.doc.lineAt(from).to < to || !isPlain(state, from, to)) return caret;
  const words = state.sliceDoc(from, to);
  const lead = words.length - words.trimStart().length;
  return { tex: words.trim(), ownLine: false, from: from + lead, to: from + lead + words.trim().length };
}

function isPlain(state: EditorState, from: number, to: number): boolean {
  let plain = !state.sliceDoc(from, to).includes("$");
  visitRange(docTree(state), from, to, (node) => {
    if (node.from < to && node.to > from && !node.type.is("Block") && !node.type.isTop) plain = false;
    return plain;
  });
  return plain;
}
