/**
 * Fence lifecycle (#91, interaction-spec §9.5, §12.4–.6).
 *
 * An unclosed fence runs to the end of the document per CommonMark, so the
 * moment ``` is typed everything below renders as one giant code block —
 * grammar-correct, wrong WYSIWYG. The behaviors here keep blocks bounded,
 * enterable, and escapable:
 *
 *   - TYPE-TIME close (§12.4): the keystroke completing a fence opener at a
 *     line's CONTENT start — top level, inside a list item, inside a quote
 *     (positions from `lineStructure`, not a line regex) — inserts an empty
 *     content line plus the matching closer at the same content column. The
 *     caret STAYS on the opener, so typing continues the language tag
 *     (```mermaid — the universal fence idiom, rendered live as the visible
 *     pill) and Enter steps onto the content line (§12.5). Quote prefixes are
 *     carried onto the inserted lines; list prefixes become continuation
 *     indent.
 *   - ENTER close: Enter at the end of an unclosed opener line (e.g. pasted)
 *     closes it with the caret inside.
 *   - ENTER step-in (§12.5): Enter on a CLOSED block's opener whose first
 *     content line is empty moves the caret onto that line instead of
 *     inserting another.
 *   - ENTER exit (§12.6): Enter on the block's empty last content line
 *     removes that line and moves the caret below the closing fence,
 *     creating the line when the block ends the document.
 *
 * Typing on a CLOSED fence's own rows re-sites into content (§12.7) — see
 * resiteFenceLineTyping — which also closes the old gap where lengthening
 * the opener in place re-opened the block.
 */

import { EditorSelection, EditorState, Prec, type Transaction } from "@codemirror/state";
import { keymap, type Command } from "@codemirror/view";

import { lineStructure } from "../core/lineStructure";
import { markersHidden } from "../core/markersHidden";
import { treeAt } from "../core/treeAt";
import { kindOfLine } from "../lineKeys/lineKind";
import { FENCE, lookup } from "../lineKeys/table";
import { firstInCode, fenceOpenedOn } from "../structure/openerText";
import { fenceContentFrom } from "./fenceContent";

/** The FencedCode syntax node, as a structural stand-in (see `paint.ts`).
 *  Exported because `fenceAt` returns it. */
export type FenceNode = {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly parent: FenceNode | null;
  getChildren(type: string): readonly FenceNode[];
};

/** Continuation prefix for a line inserted inside the same containers as
 * `line` up to `contentStart`: quote marks carry over, everything else
 * becomes plain indent, a tab as the columns it spans. */
function containerPrefix(text: string): string {
  let prefix = "";
  for (const char of text) prefix += char === ">" ? ">" : char === "\t" ? " ".repeat(4 - (prefix.length % 4)) : " ";
  return prefix;
}

const FENCE_RUN = /```|~~~/;

/** §12.7 — typing on a CLOSED fence's own rows can never edit the fence.
 * On the closing line, trailing text stops it closing (CommonMark allows no
 * info string there) and the block re-opens, swallowing everything below.
 * On the opener, typing extends the language tag — which users hit when they
 * click the block's first gray row meaning to type CODE. Both re-site: the
 * closer row onto a fresh content line before the closer; the opener row to
 * the start of the first content line. (An UNCLOSED opener still types in
 * place — that's the language flow for a pasted fence.) Editing an existing
 * language tag moves to RAW mode, spec-noted. Returns the replacement spec,
 * or null when the insertion is elsewhere. */
function resiteFenceLineTyping(
  tr: Transaction,
  from: number,
  text: string,
): { changes: { from: number; insert: string }; selection: ReturnType<typeof EditorSelection.cursor>; userEvent: string } | null {
  const state = tr.startState;
  // A fence's opener and closer rows each hold a run of three backticks or
  // tildes. On any other line the answer is null, found without the tree: a
  // lookup there parses to the end of the note, and a key in a long
  // paragraph would reparse the whole paragraph a second time.
  if (!FENCE_RUN.test(state.doc.lineAt(from).text)) return null;
  // Read at the line's end: in front of the marks the tree is still at what
  // stands before the block.
  const node = fenceAt(state, state.doc.lineAt(from).to);
  if (!node) return null;
  const marks = node.getChildren("CodeMark");
  if (marks.length < 2) return onOpenFence(state, from, text);
  const openerLine = state.doc.lineAt(node.from);
  const closer = marks[marks.length - 1];
  const closerLine = state.doc.lineAt(closer.from);
  if (from >= openerLine.from && from <= openerLine.to) {
    // Fresh-block language flow (§12.4): while the block holds no code yet,
    // typing after the opening marks extends the info string IN PLACE —
    // ```mermaid⏎ — with the visible pill as live feedback. A fence character
    // is excluded (a 4th backtick must not grow the marks), and a block WITH
    // content keeps the clicked-the-gray-row-means-code re-site below.
    const bodyIsEmpty =
      closerLine.number - openerLine.number < 2 ||
      state.doc
        .sliceString(openerLine.to, closerLine.from)
        .split("\n")
        .every((lineText) => /^[>\s]*$/.test(lineText));
    if (
      bodyIsEmpty &&
      from >= marks[0].to &&
      from <= openerLine.to &&
      text !== "`" &&
      text !== "~"
    ) {
      return null;
    }
    // No content line exists in a bare ```/``` pair post-§12.4, but a pasted
    // block may lack one — fall back to a fresh line after the opener.
    if (openerLine.to + 1 <= closerLine.from - 1) {
      const contentStart = fenceContentFrom(state.doc.line(openerLine.number + 1), node.from - openerLine.from);
      return {
        changes: { from: contentStart, insert: text },
        selection: EditorSelection.cursor(contentStart + text.length),
        userEvent: "input.type",
      };
    }
    const prefix = containerPrefix(state.doc.sliceString(openerLine.from, node.from));
    const insert = `${state.lineBreak}${prefix}${text}`;
    return {
      changes: { from: openerLine.to, insert },
      selection: EditorSelection.cursor(openerLine.to + insert.length),
      userEvent: "input.type",
    };
  }
  if (from < closerLine.from || from > closerLine.to) return null;
  const prefix = containerPrefix(state.doc.sliceString(closerLine.from, closer.from));
  const insert = `${state.lineBreak}${prefix}${text}`;
  const at = closerLine.from - 1;
  return {
    changes: { from: at, insert },
    selection: EditorSelection.cursor(at + insert.length),
    userEvent: "input.type",
  };
}

/** Text typed in front of the marks of a block with no closing fence, or
 *  between them, goes in the code, as in one that has it. Behind them it is
 *  the language. */
function onOpenFence(state: EditorState, from: number, text: string): ReturnType<typeof resiteFenceLineTyping> {
  const fence = markersHidden(state) && !/[`~]/.test(text) ? fenceOpenedOn(state, from) : null;
  if (!fence || from >= fence.markTo) return null;
  const put = firstInCode(state, fence, text);
  return { changes: { from: put.from, insert: put.insert }, selection: EditorSelection.cursor(put.from + put.caret), userEvent: "input.type" };
}

/** The keystroke that completes a ```/~~~ opener at a line's content start
 * closes the fence below, before the unclosed state can swallow the rest of
 * the document; a keystroke on a closed fence's closing line re-sites onto a
 * fresh content line (§12.7). */
export const fenceTypeAutoClose = EditorState.transactionFilter.of((tr: Transaction) => {
  if (!tr.docChanged || !tr.isUserEvent("input.type") || tr.isUserEvent("input.type.compose")) {
    return tr;
  }
  let single: { from: number; ch: string } | null = null;
  let eligible = true;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const ch = inserted.toString();
    if (single || fromA !== toA || ch.includes("\n")) eligible = false;
    else single = { from: fromA, ch };
  });
  if (!eligible || !single) return tr;

  const resited = resiteFenceLineTyping(tr, (single as { from: number }).from, (single as { ch: string }).ch);
  if (resited) return [resited];

  const { ch: typed } = single as { from: number; ch: string };
  if (typed !== "`" && typed !== "~") return tr;
  const { from } = single as { from: number };

  // The line must have been prose before the keystroke — a backtick typed
  // inside an existing block is literal, and an opener line of a closed
  // fence (typing a 4th backtick) must not stack another closer.
  const oldLine = tr.startState.doc.lineAt(from);
  const info = lineStructure(tr.startState, oldLine);

  // The fence must occupy the line's whole CONTENT — everything after the
  // block markers the grammar sees (list/task marker, quote marks).
  const contentStart = info.list ? info.list.markTo : info.contentFrom;
  const newLine = tr.newDoc.lineAt(from + 1);
  const content = tr.newDoc.sliceString(contentStart, newLine.to);
  const brk = tr.startState.lineBreak;
  // `blank`: the fence is all the line holds. `start`: text follows it, more
  // than the one word that names a language.
  const fence = /^(`{3,}|~{3,})$/.test(content) && from + 1 === newLine.to;
  const before = /^(`{3}|~{3})(?=[^`~]*\s\S)/.exec(content);
  const at = fence ? "blank" : before && from + 1 === contentStart + 3 ? "start" : "middle";
  const [action] = lookup(FENCE, kindOfLine(tr.startState, oldLine.number), kindOfLine(tr.startState, oldLine.number - 1), at);
  if (action === "typeText") return tr;
  // Left open in front of text, the fence would take the rest of the
  // document as code: it wraps the line.
  if (action === "wrapLine" && before) {
    const indent = containerPrefix(tr.newDoc.sliceString(newLine.from, contentStart));
    return [
      tr,
      {
        changes: [
          { from: from + 1, insert: `${brk}${indent}` },
          { from: newLine.to, insert: `${brk}${indent}${before[1]}` },
        ],
        selection: EditorSelection.cursor(from + 1),
        sequential: true,
      },
    ];
  }
  // Continuation prefix for the inserted lines: quote marks carry over,
  // everything else (list markers, indent) becomes plain indent so the new
  // lines stay inside the same container at the fence's column.
  const prefix = containerPrefix(tr.newDoc.sliceString(newLine.from, contentStart));
  return [
    tr,
    {
      changes: { from: newLine.to, insert: `${brk}${prefix}${brk}${prefix}${content}` },
      // The caret STAYS at the end of the opener: typing continues the
      // language tag (```mermaid), Enter steps into the body (§12.5).
      selection: EditorSelection.cursor(newLine.to),
      sequential: true,
    },
  ];
});

/** The FencedCode ancestor at `pos`, or null.
 *
 * Resolves from {@link treeAt}, not `syntaxTree`: a tree that stops short of
 * `pos` reports it as bare `Document`, and the delete guards then merge a code
 * block into the prose above it. */
export function fenceAt(state: EditorState, pos: number): FenceNode | null {
  let node = treeAt(state, pos).resolveInner(pos, -1) as unknown as FenceNode | null;
  while (node && node.name !== "FencedCode") node = node.parent;
  return node;
}

export const fenceAutoClose: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  if (main.head !== line.to) return false;

  const node = fenceAt(state, main.head);
  // Only on the fence's OPENING line.
  if (!node || node.from < line.from) return false;
  const marks = node.getChildren("CodeMark");
  const open = marks[0];
  if (!open) return false;

  if (marks.length >= 2) {
    // §12.5 — closed block: step onto an existing empty first content line.
    // "Empty" includes container prefixes — inside a blockquote that line is
    // "> ", the same shape bodyIsEmpty accepts above.
    if (line.to < state.doc.length) {
      const next = state.doc.lineAt(line.to + 1);
      const closerLine = state.doc.lineAt(marks[marks.length - 1].from);
      if (next.number < closerLine.number && /^[>\s]*$/.test(next.text)) {
        view.dispatch({
          selection: EditorSelection.cursor(next.to),
          scrollIntoView: true,
          userEvent: "select",
        });
        return true;
      }
    }
    return false;
  }

  const fence = state.sliceDoc(open.from, open.to);
  // Quote marks carry over; a list marker becomes indent, so the closer
  // and what is typed in the block stand under the opener in the same item.
  const indent = containerPrefix(state.sliceDoc(line.from, open.from));
  view.dispatch({
    changes: { from: line.to, insert: `${state.lineBreak}${indent}${state.lineBreak}${indent}${fence}` },
    selection: EditorSelection.cursor(line.to + state.lineBreak.length + indent.length),
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
};

/** Enter on the block's empty last content line exits below the fence. */
export const fenceExitBlock: Command = (view) => {
  const { state } = view;
  const { main } = state.selection;
  if (!main.empty) return false;
  const line = state.doc.lineAt(main.head);
  if (line.from !== line.to) return false; // only a fully empty line exits

  const node = fenceAt(state, main.head);
  if (!node || node.from >= line.from) return false;
  const marks = node.getChildren("CodeMark");
  if (marks.length < 2) return false; // unclosed: Enter just adds code lines
  const closing = marks[marks.length - 1];
  // The empty line must sit directly above the closing fence line.
  if (state.doc.lineAt(closing.from).number !== line.number + 1) return false;

  const docLen = state.doc.length;
  const changes = [{ from: line.from - 1, to: line.to, insert: "" }] as {
    from: number;
    to?: number;
    insert: string;
  }[];
  if (node.to === docLen) changes.push({ from: docLen, insert: state.lineBreak });
  const removed = line.to - line.from + 1;
  view.dispatch({
    changes,
    // Just past the (shifted) closing fence's newline — the line below.
    selection: EditorSelection.cursor(node.to - removed + 1),
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
};

export const fenceAutoCloseKeymap = Prec.highest(
  keymap.of([
    { key: "Enter", run: fenceAutoClose },
    { key: "Enter", run: fenceExitBlock },
  ]),
);
