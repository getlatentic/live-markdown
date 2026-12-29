/** HTML as a thing a person puts in, picks and changes. Markdown ends HTML at an
 *  empty line and reads some tags as part of the text, so what is put in is
 *  read back first: it goes in only where all of it is one block. */

import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { drawnHtmlOn, htmlBlockOn } from "../core/drawnWholeLine";
import { linePrefix, withoutPrefix, withPrefix } from "../core/linePrefix";
import { markersHidden } from "../core/markersHidden";
import { putBlock } from "../format/putBlock";
import { htmlBlocks } from "./htmlBlocks";
import { htmlProblem } from "./htmlText";

export interface HtmlBlock {
  readonly html: string;
  /** What its drawing stands for in the note: whole lines, or the HTML alone
   *  where it is on one. */
  readonly from: number;
  readonly to: number;
}

const PUT = "input.format.html";

/** The HTML drawn at `pos`, its edges with it. */
export function htmlAt(state: EditorState, pos: number): HtmlBlock | null {
  const line = state.doc.lineAt(pos);
  const one = drawnHtmlOn(state, line);
  if (one) return { html: state.sliceDoc(one.from, one.to), ...one };
  let found: HtmlBlock | null = null;
  state.field(htmlBlocks, false)?.decorations.between(pos, pos, (from, to) => {
    const lines = state.sliceDoc(from, to).split("\n");
    const prefix = linePrefix(lines[0]);
    found = { html: lines.map((text) => withoutPrefix(text, prefix)).join("\n"), from, to };
  });
  return found;
}

/** What HTML asked for now starts from: the block that is selected, or nothing
 *  at the caret. */
export function htmlToPut(state: EditorState): HtmlBlock {
  const { from, to, head, empty } = state.selection.main;
  const selected = empty || !markersHidden(state) ? null : htmlAt(state, to);
  return selected && from <= selected.from && to === selected.to ? selected : { html: "", from: head, to: head };
}

const opened = (text: string): number => (text.match(/<pre[\s>]/gi) ?? []).length - (text.match(/<\/pre\s*>/gi) ?? []).length;

/** `html` on lines with no empty one, which would end it. In `<pre>` an empty
 *  line is seen, and is written as a sign for it. */
function linesOf(html: string): string[] {
  const lines: string[] = [];
  let inPre = 0;
  for (const line of html.trim().split(/\r\n?|\n/)) {
    if (line.trim() !== "") lines.push(line);
    else if (inPre > 0) lines[lines.length - 1] += "&#10;";
    inPre += opened(line);
  }
  return lines;
}

const inOneLine = (lines: readonly string[]): string => {
  let inPre = 0;
  return lines.reduce((text, line, i) => {
    if (i > 0) inPre += opened(lines[i - 1]);
    return i === 0 ? line : text + (inPre > 0 ? `&#10;${line}` : ` ${line.trim()}`);
  }, "");
};

/** The edit that puts `lines` in, and where they are then. */
interface Put {
  readonly spec: TransactionSpec;
  readonly from: number;
  readonly to: number;
}

function putOver(state: EditorState, old: HtmlBlock, lines: readonly string[]): Put {
  const { to } = old;
  const from = old.from + linePrefix(state.sliceDoc(old.from, to)).length;
  const prefix = state.sliceDoc(state.doc.lineAt(from).from, from);
  const isBehindMarker = linePrefix(prefix) !== prefix;
  const insert = isBehindMarker ? inOneLine(lines) : lines.map((line, i) => (i === 0 ? line : withPrefix(line, prefix))).join("\n");
  const end = from + insert.length;
  return { spec: { changes: { from, to, insert }, selection: EditorSelection.cursor(end), userEvent: PUT }, from, to: end };
}

function putNew(state: EditorState, pos: number, lines: readonly string[]): Put | null {
  const block = lines.join("\n");
  const put = putBlock(state, pos, block);
  const end = put && put.start + block.length;
  return put && end !== null ? { spec: { changes: put.changes, selection: EditorSelection.cursor(end), userEvent: PUT }, from: put.start, to: end } : null;
}

/** Whether what `put` puts in is one block of HTML, and no more than it. */
function isOneBlock(state: EditorState, { spec, from, to }: Put): boolean {
  const after = state.update(spec).state;
  if (after.doc.length < to) return false;
  const block = htmlBlockOn(after, after.doc.lineAt(to));
  return block?.from === from && block.to === to;
}

/** Puts `html` in place of the block `over`, or at that place in the note.
 *  False, and nothing is changed, where it would not be drawn. */
export function putHtml(view: EditorView, html: string, over: { from: number; to: number } = htmlToPut(view.state)): boolean {
  const { state } = view;
  if (state.readOnly || htmlProblem(html) !== null) return false;
  const lines = linesOf(html);
  const old = over.from < over.to ? htmlAt(state, over.to) : null;
  if (over.from < over.to && old?.from !== over.from) return false;
  // Words, and tags of the text such as `<b>`, are a block in one of their own.
  for (const way of [lines, ["<div>", ...lines, "</div>"]]) {
    const put = old ? putOver(state, old, way) : putNew(state, over.from, way);
    if (!put || !isOneBlock(state, put)) continue;
    view.dispatch({ ...put.spec, scrollIntoView: true });
    return true;
  }
  return false;
}
