/**
 * Block-level commands — heading levels, bullet/ordered list, blockquote.
 *
 * Each command operates on the current line at the caret. Toggle
 * semantics: applying H2 to a line that's already H2 removes the
 * heading; applying H2 to a line that's H1 swaps the marker.
 *
 * These commands edit the **markdown source** at the line start.
 * Lezer reparses, decorations recompute, the heading / list / quote
 * appears rendered. No special rendering pipeline — the markers go
 * through the same hide-always treatment as user-typed markdown.
 *
 * Selection-aware: if a non-empty selection spans multiple lines,
 * the operation applies to every line. (Useful for bullet/quote.)
 */

import { EditorSelection, type ChangeSpec, type EditorState, type Line, Prec } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";

import { notOnCells } from "../core/selectedCells";
import { fenceContentFrom } from "../code/fenceContent";
import { blockPrefixEnd, lineStructure, type LineStructure } from "../core/lineStructure";
import { textStartFrom } from "../core/textStart";
import { treeAt } from "../core/treeAt";
import { codeIndents, fencePrefix, indentedCodeAt, sharedPrefix } from "./indentedCode";

/** The slice of Lezer's SyntaxNode the code-block toggle walks. */
type SyntaxNodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: SyntaxNodeLike | null;
  readonly firstChild: SyntaxNodeLike | null;
  readonly nextSibling: SyntaxNodeLike | null;
};

function eachLineInSelection(view: EditorView): Line[] {
  const lines: Line[] = [];
  const seen = new Set<number>();
  for (const range of view.state.selection.ranges) {
    let pos = range.from;
    while (pos <= range.to) {
      const line = view.state.doc.lineAt(pos);
      if (!seen.has(line.number)) {
        seen.add(line.number);
        lines.push(line);
      }
      if (line.to >= range.to) break;
      pos = line.to + 1;
    }
  }
  return lines;
}

/** Move a caret that a command left in front of its line's marker to the text.
 *  Asked of the tree after the edit, which says what is a marker now. */
function caretToText(view: EditorView): void {
  const { empty, head } = view.state.selection.main;
  const start = empty ? textStartFrom(view.state, head) : null;
  if (start !== null && start !== head) view.dispatch({ selection: EditorSelection.cursor(start), userEvent: "select" });
}

function dispatchLineChanges(view: EditorView, changes: ChangeSpec[], userEvent: string): boolean {
  if (changes.length === 0) return true;
  const changeSet = view.state.changes(changes);
  // Map the selection with assoc +1 so the caret rides forward over a prepended
  // marker, staying with the user's text rather than stranding before it.
  view.dispatch({ changes: changeSet, selection: view.state.selection.map(changeSet, 1), userEvent });
  caretToText(view);
  return true;
}

// Heading, bullet, and ordered are mutually-exclusive line types: setting one
// replaces any other already on the line (so `- x` → heading is `## x`, not
// `## - x`). Blockquote and code are containers — they compose — so they're not
// part of this set. Line classification comes from the SYNTAX TREE
// (lineStructure, #61): a `- x` inside a code fence is code, not a bullet, and
// a nested `  - x` is a bullet even though its marker isn't at column 0.

/** The selected lines the structure commands may touch, each with what the
 * grammar says it is. Code lines are excluded wholesale — a formatting toolbar
 * must never rewrite code. */
function structuredLines(view: EditorView): { line: Line; info: LineStructure }[] {
  return eachLineInSelection(view)
    .map((line) => ({ line, info: lineStructure(view.state, line) }))
    .filter(({ info }) => !info.inCode);
}

/** Replace this line's current type marker (heading or list, whichever the
 * tree found) with `marker`, or insert `marker` at the content start — so
 * nested/indented lines keep their indentation. */
function swapLineMarker({ info }: { info: LineStructure }, marker: string): ChangeSpec {
  const existing = info.heading ?? info.list;
  return existing
    ? { from: existing.markFrom, to: existing.markTo, insert: marker }
    : { from: info.contentFrom, insert: marker };
}

/** Where a marker that needs text right behind it goes on an item whose text
 *  is a quote or a heading: past the quote marks, in place of the heading.
 *  Null on any other line. */
function textInItem({ headingInItem, marksAfterMarker }: LineStructure): { from: number; to: number } | null {
  if (headingInItem) return { from: headingInItem.markFrom, to: headingInItem.markTo };
  return marksAfterMarker && { from: marksAfterMarker.to, to: marksAfterMarker.to };
}

/* -------- Heading -------- */

function makeToggleHeading(level: 1 | 2 | 3 | 4 | 5 | 6): Command {
  const marker = `${"#".repeat(level)} `;
  return (view) => {
    const changes: ChangeSpec[] = [];
    for (const entry of structuredLines(view)) {
      // A heading in a list item changes level there: the item stays.
      const heading = entry.info.heading ?? entry.info.headingInItem;
      if (heading) {
        // Already this level → back to a paragraph.
        changes.push({ from: heading.markFrom, to: heading.markTo, insert: heading.level === level ? "" : marker });
      } else {
        const inItem = textInItem(entry.info);
        changes.push(inItem ? { ...inItem, insert: marker } : swapLineMarker(entry, marker));
      }
    }
    return dispatchLineChanges(view, changes, "input.format.heading");
  };
}

/* -------- Bullet list -------- */

// All-or-nothing toggle: strip the list only when *every* selected line is
// already a bullet, otherwise make them all bullets (converting ordered items
// and leaving existing bullets be). A per-line toggle would make a mixed
// selection more inconsistent — un-bulleting some lines while bulleting others.
const toggleBulletList: Command = (view) => {
  const entries = structuredLines(view);
  const allBullets =
    entries.length > 0 && entries.every(({ info }) => info.list?.kind === "bullet");
  const changes: ChangeSpec[] = [];
  for (const entry of entries) {
    const { info } = entry;
    if (allBullets) {
      changes.push({ from: info.list!.markFrom, to: info.list!.markTo, insert: "" });
    } else if (info.list?.kind !== "bullet") {
      changes.push(swapLineMarker(entry, "- "));
    }
  }
  return dispatchLineChanges(view, changes, "input.format.list");
};

/* -------- Ordered list -------- */

// All-or-nothing toggle (see bullets). When making the selection ordered, every
// line is (re)numbered from 1 so a mixed or mis-numbered selection comes out
// sequential.
const toggleOrderedList: Command = (view) => {
  const entries = structuredLines(view);
  const allOrdered =
    entries.length > 0 && entries.every(({ info }) => info.list?.kind === "ordered");
  const changes: ChangeSpec[] = [];
  let counter = 0;
  for (const entry of entries) {
    const { info } = entry;
    if (allOrdered) {
      changes.push({ from: info.list!.markFrom, to: info.list!.markTo, insert: "" });
    } else {
      counter += 1;
      changes.push(swapLineMarker(entry, `${counter}. `));
    }
  }
  return dispatchLineChanges(view, changes, "input.format.list");
};

/* -------- Task list -------- */

// All-or-nothing toggle: strip the checkbox prefix only when every selected line
// is already a task, otherwise make them all tasks (replacing any other line
// marker; a plain line or other list item gains a `- [ ] `).
const toggleTaskList: Command = (view) => {
  const entries = structuredLines(view);
  const allTasks = entries.length > 0 && entries.every(({ info }) => info.list?.task);
  const changes: ChangeSpec[] = [];
  for (const entry of entries) {
    const { info } = entry;
    if (allTasks) {
      changes.push({ from: info.list!.markFrom, to: info.list!.markTo, insert: "" });
    } else if (!info.list?.task) {
      const inItem = textInItem(info);
      // `- [ ] # a` and `- [ ] > a` have no box: a task's text is a paragraph.
      if (inItem && view.state.sliceDoc(info.list!.markTo, inItem.from).includes(">")) changes.push({ ...inItem, insert: "- [ ] " });
      else changes.push(swapLineMarker(entry, "- [ ] "), ...(inItem ? [inItem] : []));
    }
  }
  return dispatchLineChanges(view, changes, "input.format.task");
};

/* -------- Blockquote -------- */

// Per-line (not all-or-nothing): quotes are containers, so each line
// independently gains a level or sheds its outermost one.
const toggleBlockquote: Command = (view) => {
  const changes: ChangeSpec[] = [];
  for (const { info } of structuredLines(view)) {
    changes.push(
      info.quote
        ? { from: info.quote.markFrom, to: info.quote.markTo, insert: "" }
        : { from: info.contentFrom, insert: "> " },
    );
  }
  return dispatchLineChanges(view, changes, "input.format.blockquote");
};

/* -------- Code block (toggle fenced block around selection) -------- */

/** The fenced code block the parser places `pos` in, fence lines included. */
function fencedCodeAt(state: EditorState, pos: number): { from: number; to: number; marks: { from: number; to: number }[] } | null {
  // Both sides: a caret at a block's very end touches it only from the left.
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNodeLike | null = treeAt(state, pos).resolveInner(pos, side) as unknown as SyntaxNodeLike; node; node = node.parent) {
      if (node.name !== "FencedCode") continue;
      const marks: { from: number; to: number }[] = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name === "CodeMark") marks.push({ from: child.from, to: child.to });
      }
      return { from: node.from, to: node.to, marks };
    }
  }
  return null;
}

/** Take the fence lines off the block the caret is in. An unclosed block has
 *  only its opening fence to take. What stands before the opening fence (a
 *  list marker, `> `) stays, and the first content line moves up behind it in
 *  place of its own container prefix, which spans as wide as that. What was
 *  code can be a marker now, so the caret goes to its line's text. */
function unfence(view: EditorView, block: { marks: { from: number; to: number }[] }): void {
  const doc = view.state.doc;
  const open = block.marks[0];
  const opener = doc.lineAt(open.from);
  const closer = block.marks.length > 1 ? doc.lineAt(block.marks[block.marks.length - 1].from) : null;
  const twoLines = closer !== null && closer.number === opener.number + 1;
  if (twoLines) {
    view.dispatch({ changes: { from: open.from, to: closer.to }, userEvent: "input.format.code-block" });
    return;
  }
  const changes: ChangeSpec[] = [{ from: open.from, to: firstContentFrom(view.state, opener, open.from) }];
  if (closer && closer.number !== opener.number) changes.push({ from: closer.from - 1, to: closer.to });
  view.dispatch({ changes, userEvent: "input.format.code-block" });
  caretToText(view);
}

/** Where the content of the line after `opener` starts. */
function firstContentFrom(state: EditorState, opener: Line, fenceFrom: number): number {
  if (opener.number === state.doc.lines) return opener.to;
  return fenceContentFrom(state.doc.line(opener.number + 1), fenceFrom - opener.from);
}

/** Fence the selected lines. The fence must be LONGER than any backtick run
 *  inside the wrapped content — wrapping text that itself contains ``` with a
 *  ``` fence would close the block early and spill the rest as prose. The
 *  fence lines take the first line's container prefix, so a quoted or
 *  indented block stays in its container. */
function fence(view: EditorView, firstLine: Line, lastLine: Line): void {
  const state = view.state;
  const inner = state.sliceDoc(firstLine.from, lastLine.to);
  const longestRun = (inner.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
  const marks = "`".repeat(Math.max(3, longestRun + 1));
  // Lines of different containers go in the fence as they are written.
  const shared = sharedPrefix(state, firstLine, lastLine);
  const prefix = shared ?? fencePrefix(state, firstLine);
  view.dispatch({
    changes: [
      { from: firstLine.from, insert: `${prefix}${marks}\n` },
      ...(shared === null ? codeIndents(state, firstLine, lastLine) : []),
      { from: lastLine.to, insert: `\n${prefix}${marks}` },
    ],
    selection: EditorSelection.cursor(firstLine.from + 2 * prefix.length + marks.length + 1),
    userEvent: "input.format.code-block",
  });
}

/** The last line with text of a selection from `first` to `to`. One that ends
 *  at the start of a line has none of that line in it. */
function lastSelectedLine(state: EditorState, first: Line, to: number): Line {
  let last = state.doc.lineAt(to);
  if (last.from === to && last.number > first.number) last = state.doc.line(last.number - 1);
  while (last.number > first.number && last.text.trim() === "") last = state.doc.line(last.number - 1);
  return last;
}

/** The lines a new fence goes around: the selected ones, widened to the
 *  whole of a code block at either end. */
function linesToFence(state: EditorState, from: number, to: number): [Line, Line] {
  const first = state.doc.lineAt(from);
  const last = lastSelectedLine(state, first, to);
  const firstBlock = indentedCodeAt(state, first);
  const lastBlock = indentedCodeAt(state, last) ?? fencedCodeAt(state, Math.min(to, last.to));
  return [firstBlock ? state.doc.lineAt(firstBlock.from) : first, lastBlock ? state.doc.lineAt(lastBlock.to) : last];
}

/** Inside a fenced block (on a fence line or its content) the toggle takes
 *  that block's fences off; anywhere else it fences the selected lines. The
 *  block comes from the parser, so prose between two blocks is never mistaken
 *  for code. */
const toggleCodeBlock: Command = (view) => {
  const sel = view.state.selection.main;
  const block = fencedCodeAt(view.state, sel.from);
  if (block && block.marks.length > 0) unfence(view, block);
  else fence(view, ...linesToFence(view.state, sel.from, sel.to));
  return true;
};

/* -------- Insert table (GFM 2×2 skeleton) -------- */

const TABLE_SKELETON = "| Header | Header |\n| --- | --- |\n| Cell | Cell |";
// Offset from the table's start to the first header cell's content, so the
// caret lands ready to type the first column header ("| " → 2 chars in).
const FIRST_CELL_OFFSET = 2;

/** A list item with a marker and nothing after it. */
function isEmptyItem(state: EditorState, line: Line): boolean {
  const { list, quote, inCode } = lineStructure(state, line);
  return !!list && !quote && !inCode && state.sliceDoc(blockPrefixEnd(state, line), line.to).trim() === "";
}

/** The line a table asked for at `pos` goes on or under: the caret's line, or
 *  the closing fence of the code block it is in. Null in a block with no
 *  closing fence, where nothing can go below. */
function tableAnchor(state: EditorState, pos: number): Line | null {
  const block = fencedCodeAt(state, pos);
  if (!block) return state.doc.lineAt(pos);
  return block.marks.length > 1 ? state.doc.lineAt(block.to) : null;
}

// The skeleton takes the place of a blank line or an empty list item, and
// goes under a line with text. A blank line stands on each side that has text:
// without one a list or a quote above takes the table in as more of its own
// text, and a line below is read as another row.
const insertTable: Command = (view) => {
  const { state } = view;
  const line = tableAnchor(state, state.selection.main.from);
  if (!line) return false;
  const replacesLine = line.text.trim().length === 0 || isEmptyItem(state, line);

  const hasText = (number: number): boolean => number >= 1 && number <= state.doc.lines && state.doc.line(number).text.trim() !== "";
  const prefix = replacesLine ? (hasText(line.number - 1) ? "\n" : "") : "\n\n";
  const suffix = hasText(line.number + 1) ? "\n" : "";
  const from = replacesLine ? line.from : line.to;
  const caret = from + prefix.length + FIRST_CELL_OFFSET;

  view.dispatch({
    changes: { from, to: line.to, insert: `${prefix}${TABLE_SKELETON}${suffix}` },
    selection: EditorSelection.range(caret, caret + "Header".length),
    userEvent: "input.format.table",
  });
  return true;
};

export const blockCommands = {
  toggleHeading1: notOnCells(makeToggleHeading(1)),
  toggleHeading2: notOnCells(makeToggleHeading(2)),
  toggleHeading3: notOnCells(makeToggleHeading(3)),
  toggleBulletList: notOnCells(toggleBulletList),
  toggleOrderedList: notOnCells(toggleOrderedList),
  toggleTaskList: notOnCells(toggleTaskList),
  toggleBlockquote: notOnCells(toggleBlockquote),
  toggleCodeBlock: notOnCells(toggleCodeBlock),
  insertTable: notOnCells(insertTable),
};

export const blockCommandsKeymap = Prec.high(
  keymap.of([
    { key: "Mod-1", run: blockCommands.toggleHeading1 },
    { key: "Mod-2", run: blockCommands.toggleHeading2 },
    { key: "Mod-3", run: blockCommands.toggleHeading3 },
    { key: "Mod-Shift-7", run: blockCommands.toggleOrderedList },
    { key: "Mod-Shift-8", run: blockCommands.toggleBulletList },
    { key: "Mod-Shift-9", run: blockCommands.toggleBlockquote },
  ]),
);
