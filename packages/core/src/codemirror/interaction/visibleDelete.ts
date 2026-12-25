/**
 * Backspace / Delete normalizer — spec section 8.2 and 8.3.
 *
 * Two invariants this enforces:
 *
 *   1. **Backspace deletes visible content first.** Hidden markdown
 *      markers are never the unit of deletion in Rich Edit Mode.
 *      So pressing backspace at the end of `**bold**` removes the
 *      `d` (turning the source into `**bol**`), not the closing `**`.
 *
 *   2. **Empty styled spans collapse entirely.** If a backspace
 *      would leave a span with no content (e.g. backspace inside
 *      `**X**` where `X` is the only char), we delete the entire
 *      construct — markers and all — instead of leaving dangling
 *      `****` / `[]()` / ` `` ` behind.
 *
 * The same rules apply forward for Delete.
 *
 * Constructs we normalise:
 *
 *   * `StrongEmphasis` (`**…**`)
 *   * `Emphasis` (`*…*` / `_…_`)
 *   * `InlineCode` (`` `…` ``)
 *   * `Link` (`[…](…)`)
 *   * `Strikethrough` (`~~…~~`)
 *
 * Each is identified by Lezer's node name; the content range is
 * `firstChild.to .. lastChild.from`.
 */

import { countColumn, EditorSelection, type ChangeSpec, type EditorState, type Line } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { fenceBackspaceGuard, fenceDeleteGuard } from "../code/fenceDeleteGuards";
import { startsBlock } from "../list/itemLines";
import { splitsFence } from "../code/fenceSplit";
import { mathBackspaceGuard, mathDeleteGuard } from "../math/mathDeleteGuards";
import { armedTable, setArmedTable } from "../table/tableArmed";
import { editChangesTable } from "../table/tableExtent";
import { tableField } from "../table/tableField";
import { closingGapBreaksTable, hasText, joinedReadsAsRow, joinsHeader, readsAsRow, tableEndingOn, tableStartingOn, tableUnder } from "../table/tableJoinGuard";
import { joinedAcross } from "./lineBreak";
import { visibleCharAfter, visibleCharBefore } from "./visiblePosition";
import { blockPrefixEnd, codeContainerColumn, lineStructure } from "../core/lineStructure";
import { treeAt } from "../core/treeAt";
import { takeBlankLineAboveCode } from "../code/codeBlankLine";
import { settledKeyEdit, withListNumbers, withListNumbersKeepingCode } from "../structure/listNumbersAfter";

export { blockPrefixEnd };

// Lezer's SyntaxNode type isn't directly exposed via @codemirror/language's
// public types and `@lezer/common` is a transitive dep. The structural
// shape we use is small enough to inline rather than pull a new direct
// dependency just for the type.
type SyntaxNodeLike = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: SyntaxNodeLike | null;
  readonly firstChild: SyntaxNodeLike | null;
  readonly lastChild: SyntaxNodeLike | null;
  readonly nextSibling: SyntaxNodeLike | null;
};

const COLLAPSIBLE_SPAN_NAMES = new Set([
  "StrongEmphasis",
  "Emphasis",
  "InlineCode",
  "Link",
  "Strikethrough",
]);

/**
 * Length of a line's leading block prefix, read from its text alone.
 *
 * @deprecated Text alone cannot tell a marker from text that looks like one:
 * `2. foo` continuing a paragraph, `- b` in indented code. The editor uses
 * {@link blockPrefixEnd}, which asks the parser; this stays for callers of
 * the published API.
 */
export function blockPrefixLength(lineText: string): number {
  const match = lineText.match(/^(?:\s*(?:[-*+]|\d+[.)])\s+|#{1,6}\s+|>\s?)+/);
  return match ? match[0].length : 0;
}

/**
 * If the planned deletion `[from, to]` would empty (or already empties)
 * a collapsible styled span, return the span's full source range
 * (markers included). Otherwise return `null`.
 */
function findCollapsibleSpan(
  view: EditorView,
  from: number,
  to: number,
): { from: number; to: number } | null {
  const tree = treeAt(view.state, to);
  // Walk up from the deletion's left edge.
  let node: SyntaxNodeLike | null = tree.resolveInner(from, 1) as unknown as SyntaxNodeLike;
  while (node) {
    if (COLLAPSIBLE_SPAN_NAMES.has(node.name)) {
      const first = node.firstChild;
      const last = closingMark(node);
      if (first && last && first !== last) {
        const contentStart = first.to;
        const contentEnd = last.from;
        // Remaining content after deletion =
        //   [contentStart, from) ∪ [to, contentEnd)
        // span collapses if both halves are empty.
        const leftKept = Math.max(0, from - contentStart);
        const rightKept = Math.max(0, contentEnd - to);
        if (leftKept === 0 && rightKept === 0) {
          return { from: node.from, to: node.to };
        }
      }
      // Stop at the first collapsible match — outer spans aren't
      // affected by inner-content deletes.
      break;
    }
    node = node.parent;
  }
  return null;
}

/** The mark that closes a span's content: a link's `]`, since its address
 *  follows the text; any other span's last child. */
function closingMark(span: SyntaxNodeLike): SyntaxNodeLike | null {
  if (span.name !== "Link") return span.lastChild;
  for (let child = span.firstChild?.nextSibling ?? null; child; child = child.nextSibling) {
    if (child.name === "LinkMark") return child;
  }
  return span.lastChild;
}

export interface TextRange {
  from: number;
  to: number;
}

/** `ranges` in order, with any that touch or overlap made one. */
function merged(ranges: readonly TextRange[]): TextRange[] {
  const out: TextRange[] = [];
  for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to);
    else out.push({ ...range });
  }
  return out;
}

/** Each range widened over the styled span it empties (§8.3), until none
 *  widens further: emptying an inner span can empty the one around it. */
function withEmptiedSpans(view: EditorView, ranges: readonly TextRange[]): TextRange[] {
  let current = merged(ranges);
  for (;;) {
    const widened = merged(
      current.map((range) => {
        const span = findCollapsibleSpan(view, range.from, range.to);
        return span ? { from: Math.min(range.from, span.from), to: Math.max(range.to, span.to) } : range;
      }),
    );
    const settled = widened.length === current.length && widened.every((range, i) => range.from === current[i].from && range.to === current[i].to);
    if (settled) return widened;
    current = widened;
  }
}

/**
 * Delete runs of visible text in one edit. A span a run empties goes whole,
 * markers and all, along with the rest of what was asked. The caret ends
 * where the text nearest it stood: the last run's start going backward, the
 * first's going forward.
 */
export function deleteVisible(view: EditorView, ranges: readonly TextRange[], direction: "backward" | "forward", keepsCode = false): boolean {
  const deletions = merged(withEmptiedSpans(view, ranges.filter((range) => range.from < range.to)).map((range) => joinedAcross(view.state, range)));
  if (deletions.length === 0) return true;
  // Nothing goes that would change a table it does not take whole.
  if (editChangesTable(view.state, deletions)) return true;
  // Nor would one that leaves a lone fence line to swallow what follows.
  if (splitsFence(view.state, deletions)) return true;
  const plain = view.state.changes(deletions.map((range): ChangeSpec => ({ ...range, insert: "" })));
  const changes = keepsCode ? withListNumbersKeepingCode(view.state, plain) : withListNumbers(view.state, plain);
  // A selection that would change the code of a line it leaves does nothing.
  if (!changes) return true;
  const nearest = direction === "backward" ? deletions[deletions.length - 1] : deletions[0];
  view.dispatch({
    changes,
    selection: EditorSelection.cursor(changes.mapPos(nearest.from, -1)),
    userEvent: `delete.${direction}`,
    scrollIntoView: true,
  });
  return true;
}

/** Join the next line, whose item's marker the join takes, with the
 *  ordered items after it numbered as the joined document reads them. */
function joinTakingMarker(view: EditorView, lineEnd: number, textFrom: number): boolean {
  const { state } = view;
  const { from, to } = joinedAcross(state, { from: lineEnd, to: textFrom });
  if (editChangesTable(state, [{ from, to }])) return true;
  // A task's text that starts a block would stop being text without its box.
  const taken = lineStructure(state, state.doc.lineAt(to)).list;
  if (taken?.task && startsBlock(state, state.sliceDoc(to, state.doc.lineAt(to).to))) return true;
  if (joinAfterBareMarker(view, from, to, "forward")) return true;
  // Taking it would turn an item after it into code: the key does nothing.
  const changes = settledKeyEdit(state, state.changes({ from, to }));
  if (changes) view.dispatch({ changes, selection: EditorSelection.cursor(from), userEvent: "delete.forward", scrollIntoView: true });
  return true;
}

/** `pos` is inside an indented code block, whose indent is part of its text. */
function readsAsCode(state: EditorState, pos: number): boolean {
  for (let node: { name: string; parent: unknown } | null = treeAt(state, pos).resolveInner(pos, 1); node; node = node.parent as typeof node) {
    if (node.name === "CodeBlock") return true;
  }
  return false;
}

/** The line ends at `pos` with a list marker or a heading's hashes, and no
 *  space after them. */
function endsInBareMarker(state: EditorState, line: Line, pos: number): boolean {
  if (/[ \t]/.test(state.sliceDoc(pos - 1, pos))) return false;
  const { list, heading, headingInItem } = lineStructure(state, line);
  return list?.markTo === pos || (headingInItem ?? heading)?.markTo === pos;
}

/** Text that joins a line ending in a bare marker, as `2.`, `-` or `#`,
 *  goes after the space a marker is written with, without the indent it
 *  had: right after the marker it would be text of the item above, or
 *  code. False where the join is not one. */
export function joinAfterBareMarker(view: EditorView, from: number, to: number, direction: "forward" | "backward"): boolean {
  const { state } = view;
  const line = state.doc.lineAt(from);
  if (!endsInBareMarker(state, line, from) || editChangesTable(state, [{ from, to }]) || state.doc.lineAt(to).number === line.number) return false;
  const rest = state.sliceDoc(to, state.doc.lineAt(to).to);
  if (rest.trim() === "") return false;
  const indent = /^[ \t]*/.exec(rest)![0].length;
  // A code's indent is its own: only the marker's space goes in.
  const changes = settledKeyEdit(state, state.changes({ from, to: readsAsCode(state, to + indent) ? to : to + indent, insert: " " }));
  if (changes) view.dispatch({ changes, selection: EditorSelection.cursor(from + 1), userEvent: `delete.${direction}`, scrollIntoView: true });
  return true;
}

export function applyDeletion(view: EditorView, from: number, to: number, keepsCode = false): boolean {
  return deleteVisible(view, [{ from, to }], from < view.state.selection.main.head ? "backward" : "forward", keepsCode);
}

/** The table whose source ends just before `pos` (only whitespace between), or
 *  null — so Backspace can treat a table as one atomic block rather than edit
 *  its hidden `| … |` source. */
export function tableBefore(view: EditorView, pos: number): { from: number; to: number } | null {
  let p = pos;
  while (p > 0 && /\s/.test(view.state.doc.sliceString(p - 1, p))) p--;
  let found: { from: number; to: number } | null = null;
  view.state.field(tableField, false)?.between(p, p, (from, to) => {
    if (to === p) {
      found = { from, to };
      return false;
    }
  });
  return found;
}

/** The table whose source starts just after `pos`: on its line past only
 *  space, or at the start of the next line, past its indent and quote
 *  marks. An empty line between is no table's. */
function tableAfter(view: EditorView, pos: number): { from: number; to: number } | null {
  const { doc } = view.state;
  const line = doc.lineAt(pos);
  let p = pos + /^[ \t]*/.exec(doc.sliceString(pos, line.to))![0].length;
  if (p === line.to && line.to < doc.length) {
    const next = doc.lineAt(line.to + 1);
    p = next.from + /^[ \t>]*/.exec(next.text)![0].length;
  }
  let found: { from: number; to: number } | null = null;
  view.state.field(tableField, false)?.between(p, p, (from, to) => {
    if (from === p) {
      found = { from, to };
      return false;
    }
  });
  return found;
}

/**
 * Two-press table delete (Zettlr-style). When the caret reaches a table from
 * the line below/above, the first press parks the caret at the table's `edge`
 * — a visible caret sitting just past the table, NOT a selection — and arms
 * it. The second press, the table still armed, removes the whole table. A
 * caret that reached the edge some other way, by typing a row under the
 * table or by moving there, arms it first. Never edits the hidden `| … |`
 * source.
 */
export function tableDeleteStep(
  view: EditorView,
  table: { from: number; to: number },
  pos: number,
  edge: number,
): boolean {
  const armed = armedTable(view.state);
  if (pos === edge && armed?.from === table.from && armed.edge === (edge === table.to ? "end" : "start")) {
    return applyDeletion(view, table.from, table.to);
  }
  view.dispatch({
    selection: EditorSelection.cursor(edge),
    effects: setArmedTable.of({ from: table.from, edge: edge === table.to ? "end" : "start" }),
    userEvent: "select",
    scrollIntoView: true,
  });
  return true;
}

/**
 * Backspace where the line's own rules do not apply: the visible character
 * before the caret goes, or, with none on this line, the line joins the one
 * above (spec §8.1, §8.2).
 */
export function deleteBefore(view: EditorView, pos: number): boolean {
  // The unit of deletion is the visible grapheme left of the caret — never a
  // hidden marker, and never marker + char folded together (the caret can rest
  // on either side of a hidden closing `**`; both must delete just the char).
  const ch = visibleCharBefore(view, pos);
  const line = view.state.doc.lineAt(pos);
  const { quoteTo, inFence, marksAfterMarker } = lineStructure(view.state, line);
  // A quote or a heading after a list marker is the innermost mark: it goes
  // on its own.
  if (marksAfterMarker && pos > marksAfterMarker.innermost && (!ch || ch.to <= marksAfterMarker.to)) {
    return applyDeletion(view, marksAfterMarker.innermost, marksAfterMarker.to);
  }
  if (!ch) return true; // nothing visible before the caret (doc/line 1 start)
  // The previous visible char is on an earlier line. This is a line-join, not
  // an inline delete: delete only the preceding newline + this line's block
  // prefix (a quote's `> `), leaving inline content and its hidden leading
  // markers (`**B**`) intact.
  // A drawn block ending at the caret is the character itself, not a join.
  // The space after a nested quote's mark is drawn, but it is still part
  // of the line's quote marks, so a caret at their end is at the start.
  // A `>` the parser reads as code or text is no quote mark.
  // A fenced code line starts where its code does, past its container's
  // indent. An indented block's indent is its own, as are a quoted line's
  // spaces past its marks.
  const startsAt = inFence ? blockPrefixEnd(view.state, line) : quoteTo;
  const atStart = ch.to <= line.from || (startsAt !== null && ch.to <= startsAt);
  if (inFence && !atStart) {
    const split = splitTab(view, line, ch);
    if (split) return split;
  }
  if (atStart && line.from > 0) {
    // Fence and `$$` lines are structure: crossing one walls, parks, or
    // collapses the block instead of merging text into it (§12.1–.2).
    if (fenceBackspaceGuard(view, pos) || mathBackspaceGuard(view, pos)) return true;
    const above = view.state.doc.lineAt(line.from - 1);
    // Text joined onto a table's last row is more of the row; across an
    // empty line it stands under the table, where only a paragraph is a row.
    const under = hasText(view.state, line) ? tableUnder(view.state, above) : null;
    if (under && (tableEndingOn(view.state, above) || joinedReadsAsRow(view.state, line, true))) return tableDeleteStep(view, under, pos, under.to);
    if (joinsHeader(view.state, above, line)) return true;
    if (takeBlankLineAboveCode(view, above, line, "backward")) return true;
    const joined = blockPrefixEnd(view.state, line);
    return joinAfterBareMarker(view, line.from - 1, joined, "backward") || applyDeletion(view, line.from - 1, joined);
  }
  return applyDeletion(view, ch.from, ch.to);
}

const TAB_SIZE = 4;

/** Backspace over a tab in fenced code that spans the container's indent
 *  and the code: the tab is written as the spaces it spanned, less one
 *  column of code, so the line stays in its container. */
function splitTab(view: EditorView, line: Line, ch: { from: number; to: number }): boolean {
  if (view.state.sliceDoc(ch.from, ch.to) !== "\t") return false;
  const start = countColumn(line.text, TAB_SIZE, ch.from - line.from);
  const end = start + TAB_SIZE - (start % TAB_SIZE);
  const container = codeContainerColumn(view.state, line);
  if (start >= container || end <= container) return false;
  const spaces = " ".repeat(end - start - 1);
  view.dispatch({
    changes: { from: ch.from, to: ch.to, insert: spaces },
    selection: EditorSelection.cursor(ch.from + spaces.length),
    scrollIntoView: true,
    userEvent: "delete.backward",
  });
  return true;
}

/**
 * Delete where no rule of the line applies: the visible character after the
 * caret goes, or, with none on this line, the line below joins this one. A
 * table just after the caret is taken in two presses, as by Backspace (§8.4).
 */
export function deleteAfter(view: EditorView, pos: number): boolean {
  const docLen = view.state.doc.length;
  const after = tableAfter(view, pos);
  if (after) return tableDeleteStep(view, after, pos, after.from);
  // The unit of deletion is the visible grapheme right of the caret — from a
  // line start this skips a hidden opening `**` and deletes the first letter,
  // never carving `**C` out of `**Compose**`.
  const ch = visibleCharAfter(view, pos);
  if (!ch) return true; // nothing visible after the caret
  const line = view.state.doc.lineAt(pos);
  // Forward-join — the mirror of backspace's line-join. The next visible char
  // is on a later line; delete only the newline + the next line's block
  // prefix, keeping inline markers on both sides.
  if (ch.from >= line.to && line.to < docLen) {
    if (fenceDeleteGuard(view, pos) || mathDeleteGuard(view, pos)) return true;
    const { state } = view;
    const next = state.doc.lineAt(line.to + 1);
    const afterNext = next.number < state.doc.lines ? state.doc.line(next.number + 1) : null;
    // Text joined onto a table's last row is more of the row. From the
    // table's end the empty line goes and the next line moves up whole;
    // from the empty line the next line's text joins it, without its marker.
    const under = tableUnder(state, line);
    if (under) {
      const endsTable = tableEndingOn(state, line) !== null;
      if (endsTable && hasText(state, next)) return true;
      const lifted = endsTable ? afterNext : next;
      const row = lifted && hasText(state, lifted) && (endsTable ? readsAsRow(state, lifted, under) : joinedReadsAsRow(state, lifted, true));
      if (row) return true;
    }
    const tableBelowGap = afterNext && !hasText(state, next) ? tableStartingOn(state, afterNext) : null;
    if (tableBelowGap && closingGapBreaksTable(state, line, tableBelowGap)) return true;
    if (joinsHeader(state, line, next)) return true;
    if (takeBlankLineAboveCode(view, line, next, "forward")) return true;
    const end = blockPrefixEnd(state, next);
    const taken = lineStructure(state, next).list;
    // An empty item goes whole, the spaces after its marker too.
    if (taken && end === taken.markTo) return joinTakingMarker(view, line.to, state.sliceDoc(end, next.to).trim() === "" ? next.to : end);
    return joinAfterBareMarker(view, line.to, end, "forward") || applyDeletion(view, line.to, end);
  }
  return applyDeletion(view, ch.from, ch.to);
}

