/**
 * §12.9 — a closed fence's marker rows never hold the caret.
 *
 * The opener/closer lines are block chrome: a caret parked there types
 * somewhere else (the §12.7 re-site), which reads as a jump. Instead the
 * caret is re-placed the moment a selection lands on a marker row:
 *
 *   - pointer clicks: nearest content edge (opener → first content line's
 *     start, closer → last content line's end)
 *   - forward motion (Down/Right): through the row into the block, or out
 *     below it, past the next line's markers; holds at the content edge when
 *     nothing follows the block
 *   - backward motion (Up/Left): out above the block, or back to content
 *
 * A fence currently rendered as a BLOCK WIDGET (a mermaid diagram) inverts
 * the rule: moving the caret INTO its content would reveal the source — so a
 * click landing beside the widget flipped the diagram to code. Those fences
 * snap the caret to the boundary OUTSIDE the block instead; entering one is
 * a deliberate act (double-click / Edit chip / click-to-edit).
 *
 * Unclosed fences keep the caret — typing a language on a pasted opener
 * needs it — and so does the opener of a block with no content line, where
 * the language is typed (§12.7 re-sites any typing there safely). Range selections and multi-cursor pass through.
 */

import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";

import { blockPrefixEnd } from "../core/lineStructure";
import { fenceAt } from "./fenceAutoClose";
import { fenceContentFrom } from "./fenceContent";
import { mermaidField } from "../mermaid/mermaidPlugin";

/** Is this fence currently replaced by a rendered block widget? */
function widgetCovered(state: EditorState, from: number, to: number): boolean {
  const field = state.field(mermaidField, false);
  if (!field) return false;
  let covered = false;
  field.decorations.between(from, to, () => {
    covered = true;
    return false;
  });
  return covered;
}

export const fenceCaretGuard = EditorState.transactionFilter.of((tr: Transaction) => {
  if (tr.docChanged || !tr.selection) return tr;
  if (tr.selection.ranges.length > 1) return tr;
  const sel = tr.selection.main;
  if (!sel.empty) return tr;

  const state = tr.startState;
  const line = state.doc.lineAt(sel.head);
  if (line.to === line.from) return tr;
  const node = fenceAt(state, line.to);
  if (!node) return tr;
  const marks = node.getChildren("CodeMark");
  if (marks.length < 2) return tr;

  const openerLine = state.doc.lineAt(node.from);
  const closerLine = state.doc.lineAt(marks[marks.length - 1].from);
  if (closerLine.number - openerLine.number < 2) return tr;
  const onOpener = line.number === openerLine.number;
  if (!onOpener && line.number !== closerLine.number) return tr;

  const covered = widgetCovered(state, node.from, node.to);
  // §12.9 exempts the opener of a block with no content, and a body of only
  // blank (or quote-prefixed blank) lines is no content — the shape
  // type-time auto-close leaves while the language is still being typed on
  // the opener, where arrowing over a typo must not throw the caret out.
  // The closer holds no caret whatever the body. Widget-rendered fences keep
  // the outside-snap: their opener is hidden chrome regardless of body.
  if (!covered && onOpener) {
    let bodyEmpty = true;
    for (let n = openerLine.number + 1; n < closerLine.number; n += 1) {
      if (!/^[>\s]*$/.test(state.doc.line(n).text)) {
        bodyEmpty = false;
        break;
      }
    }
    if (bodyEmpty) return tr;
  }

  const oldHead = state.selection.main.head;
  const pointer = tr.isUserEvent("select.pointer");
  const backward = !pointer && sel.head < oldHead;

  let target: number;
  if (covered) {
    target = onOpener ? openerLine.from : closerLine.to;
  } else {
    // Past the prefix a fence in a list item or a quote carries on each line:
    // typed in front of it, text would leave the container, and the fence.
    const contentStart = fenceContentFrom(state.doc.line(openerLine.number + 1), node.from - openerLine.from);
    const lastContentEnd = closerLine.from - 1;
    if (onOpener) {
      target = backward && openerLine.from > 0 ? openerLine.from - 1 : contentStart;
    } else if (pointer || backward) {
      target = lastContentEnd;
    } else {
      target = closerLine.to < state.doc.length ? blockPrefixEnd(state, state.doc.line(closerLine.number + 1)) : lastContentEnd;
    }
  }
  if (target === sel.head) return tr;
  return [tr, { selection: EditorSelection.cursor(target), sequential: true }];
});
