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

import { countColumn, EditorSelection, type ChangeSpec, type EditorState, type Line, Prec } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";

import { whenEditable } from "../core/whenEditable";
import { TAB } from "../core/containerColumns";
import { caretToEditor, isTypingElsewhere } from "../core/heldInput";
import { markersHidden } from "../core/markersHidden";
import { notOnCells } from "../core/selectedCells";
import { fenceContentFrom } from "../code/fenceContent";
import type { LineStructure } from "../core/lineStructure";
import type { Replacement } from "../structure/print";
import { fencedCodeAt, tableAround } from "./blocksAround";
import { caretToText, lineCommand, markerPut, type SelectedLine } from "./lineCommand";
import { toggleBlockquote } from "./quoteCommand";
import { insertForm } from "../form/insertForm";
import { insertBlock } from "./putBlock";
import { codeIndents, fencePrefix, indentedCodeAt, sharedPrefix } from "./indentedCode";

// Heading, bullet, and ordered are mutually-exclusive line types: setting one
// replaces any other already on the line (so `- x` → heading is `## x`, not
// `## - x`). Blockquote and code are containers — they compose — so they're not
// part of this set. Line classification comes from the SYNTAX TREE
// (lineStructure, #61): a `- x` inside a code fence is code, not a bullet, and
// a nested `  - x` is a bullet even though its marker isn't at column 0.

/** Replace this line's current type marker (heading or list, whichever the
 * tree found) with `marker`, or insert `marker` at the content start — so
 * nested/indented lines keep their indentation. */
function swapLineMarker(state: EditorState, entry: SelectedLine, marker: string): Replacement {
  const existing = entry.info.heading ?? entry.info.list;
  return existing
    ? { from: existing.markFrom, to: existing.markTo, insert: marker }
    : markerPut(state, entry, marker);
}

/** `mark` taken off with all the spaces behind it: in front of a line's text
 *  they can make code of it. */
function markerOff(state: EditorState, { markFrom, markTo }: { markFrom: number; markTo: number }): Replacement {
  const text = state.sliceDoc(markTo, state.doc.lineAt(markTo).to);
  return { from: markFrom, to: markTo + /^[ \t]*/.exec(text)![0].length, insert: "" };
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
  return lineCommand("input.format.heading", (state, lines) => {
    const changes: Replacement[] = [];
    for (const entry of lines) {
      // A heading in a list item changes level there: the item stays.
      const heading = entry.info.heading ?? entry.info.headingInItem;
      if (heading) {
        // Already this level → back to a paragraph.
        const isOff = heading.level === level;
        changes.push({ from: heading.markFrom, to: heading.markTo, insert: isOff ? "" : marker });
      } else {
        const inItem = textInItem(entry.info);
        changes.push(inItem ? { ...inItem, insert: marker } : swapLineMarker(state, entry, marker));
        // Hashes the text ends in would be the heading's, and hidden.
        const hashes = /[ \t](?=#+[ \t]*$)/.exec(entry.line.text);
        const at = hashes && entry.line.from + hashes.index + 1;
        if (at && at > (inItem?.to ?? entry.info.list?.markTo ?? entry.info.contentFrom)) changes.push({ from: at, to: at, insert: "\\" });
      }
    }
    return changes;
  }, { isContainer: false, needsText: true });
}

/* -------- Bullet list -------- */

// All-or-nothing toggle: strip the list only when *every* selected line is
// already a bullet, otherwise make them all bullets (converting ordered items
// and leaving existing bullets be). A per-line toggle would make a mixed
// selection more inconsistent — un-bulleting some lines while bulleting others.
const toggleBulletList = lineCommand("input.format.list", (state, entries) => {
  const allBullets =
    entries.length > 0 && entries.every(({ info }) => info.list?.kind === "bullet");
  const changes: Replacement[] = [];
  for (const entry of entries) {
    const { info } = entry;
    if (allBullets) {
      changes.push(markerOff(state, info.list!));
    } else if (info.list?.kind !== "bullet") {
      changes.push(swapLineMarker(state, entry, "- "));
    }
  }
  return changes;
});

/* -------- Ordered list -------- */

/** The number of an item at `column`: a deeper list counts from 1. */
function nextNumber(counts: { column: number; count: number }[], column: number): number {
  while (counts.length > 0 && counts[counts.length - 1].column > column) counts.pop();
  if (counts.length === 0 || counts[counts.length - 1].column < column) counts.push({ column, count: 0 });
  return (counts[counts.length - 1].count += 1);
}

// All-or-nothing toggle (see bullets). When making the selection ordered, every
// line is (re)numbered from 1 so a mixed or mis-numbered selection comes out
// sequential.
const toggleOrderedList = lineCommand("input.format.list", (state, entries) => {
  const allOrdered =
    entries.length > 0 && entries.every(({ info }) => info.list?.kind === "ordered");
  const changes: Replacement[] = [];
  const counts: { column: number; count: number }[] = [];
  for (const entry of entries) {
    const { info } = entry;
    if (allOrdered) {
      changes.push(markerOff(state, info.list!));
    } else {
      changes.push(swapLineMarker(state, entry, `${nextNumber(counts, countColumn(entry.line.text, TAB, info.contentFrom - entry.line.from))}. `));
    }
  }
  return changes;
});

/* -------- Task list -------- */

// All-or-nothing toggle: strip the checkbox prefix only when every selected line
// is already a task, otherwise make them all tasks (replacing any other line
// marker; a plain line or other list item gains a `- [ ] `).
const toggleTaskList = lineCommand("input.format.task", (state, entries) => {
  const allTasks = entries.length > 0 && entries.every(({ info }) => info.list?.task);
  const changes: Replacement[] = [];
  for (const entry of entries) {
    const { info } = entry;
    if (allTasks) {
      changes.push(markerOff(state, info.list!));
    } else if (!info.list?.task) {
      const inItem = textInItem(info);
      // `- [ ] # a` and `- [ ] > a` have no box: a task's text is a paragraph.
      if (inItem && state.sliceDoc(info.list!.markTo, inItem.from).includes(">")) changes.push({ ...inItem, insert: "- [ ] " });
      else changes.push(swapLineMarker(state, entry, "- [ ] "), ...(inItem ? [{ ...inItem, insert: "" }] : []));
    }
  }
  return changes;
}, { needsText: true });

/* -------- Code block (toggle fenced block around selection) -------- */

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
 *  whole of a code block or a table at either end. */
function linesToFence(state: EditorState, from: number, to: number): [Line, Line] {
  const first = state.doc.lineAt(from);
  const last = lastSelectedLine(state, first, to);
  const firstBlock = indentedCodeAt(state, first) ?? tableAround(state, first.to);
  const lastBlock = indentedCodeAt(state, last) ?? tableAround(state, last.to) ?? fencedCodeAt(state, Math.min(to, last.to));
  return [firstBlock ? state.doc.lineAt(firstBlock.from) : first, lastBlock ? state.doc.lineAt(lastBlock.to) : last];
}

/** Inside a fenced block (on a fence line or its content) the toggle takes
 *  that block's fences off; anywhere else it fences the selected lines. The
 *  block comes from the parser, so prose between two blocks is never mistaken
 *  for code. */
const insertCodeBlock = insertBlock("```\n\n```", { from: 4, to: 4 }, "input.format.code-block");

const toggleCodeBlock: Command = (view) => {
  caretToEditor(view);
  // Fences around a row would take the table apart.
  if (markersHidden(view.state) && tableAround(view.state, view.state.selection.main.head)) return insertCodeBlock(view);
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

const insertTable = insertBlock(TABLE_SKELETON, { from: FIRST_CELL_OFFSET, to: FIRST_CELL_OFFSET + "Header".length }, "input.format.table");

/* -------- Insert a line across the page, a diagram -------- */

const insertDivider = insertBlock("---", { from: 3, to: 3 }, "input.format.divider");

const DIAGRAM_START = "```mermaid\nflowchart TD\n  ";
const DIAGRAM_FIRST = "Start";
const insertDiagram = insertBlock(`${DIAGRAM_START}${DIAGRAM_FIRST} --> End\n\`\`\``, { from: DIAGRAM_START.length, to: DIAGRAM_START.length + DIAGRAM_FIRST.length }, "input.format.diagram");

/** For a kind of line, which a row of a table can not be. While a cell is typed
 *  in, the editor's caret is on some other line. */
const onLines = (command: Command): Command => notOnCells((view) => isTypingElsewhere(view) || command(view));

export const blockCommands = whenEditable({
  toggleHeading1: onLines(makeToggleHeading(1)),
  toggleHeading2: onLines(makeToggleHeading(2)),
  toggleHeading3: onLines(makeToggleHeading(3)),
  toggleBulletList: onLines(toggleBulletList),
  toggleOrderedList: onLines(toggleOrderedList),
  toggleTaskList: onLines(toggleTaskList),
  toggleBlockquote: onLines(toggleBlockquote),
  toggleCodeBlock: notOnCells(toggleCodeBlock),
  insertCodeBlock: notOnCells(insertCodeBlock),
  insertTable: notOnCells(insertTable),
  insertDivider: notOnCells(insertDivider),
  insertDiagram: notOnCells(insertDiagram),
  insertForm: notOnCells(insertForm),
});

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
