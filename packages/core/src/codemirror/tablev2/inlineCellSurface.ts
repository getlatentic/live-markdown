/**
 * The cell `<td>` itself edits (ADR 0001 §Editing surface).
 *
 * `begin` swaps the rendered cell content for the raw text and flips the cell
 * to `contenteditable="plaintext-only"`; the browser owns caret, typing, and
 * intra-cell selection from there. Live text and caret are mirrored into
 * surface state on every input/selection change, because the DOM copy is NOT
 * durable: any widget patch rewrites cell innerHTML from (stale) data, and a
 * full widget recreate replaces the element wholesale. `reanchor` restores
 * text, caret, and focus onto whatever element currently renders the cell.
 */

import { type EditorView, type ViewUpdate } from "@codemirror/view";

import { inlineScanRulesFacet } from "../core/inlineScan";
import { renderCellInto } from "../table/tableCell";
import { modelAt } from "../table/tableGeometry";
import { cellAt } from "../table/tableCellNav";
import {
  type ActiveEdit,
  type CellEditingSurface,
  type CellRef,
  WRITE_AFTER,
  caretOffset,
  cellElement,
  cellRefOf,
  cellStart,
  setCaret,
  stopTyping,
} from "./cellEditingSurface";
import { cellCaretAt, EditedCell } from "./editedCell";
import { Pause } from "./pause";

interface EditState {
  view: EditorView;
  cell: EditedCell;
  el: HTMLElement;
}

/** Draws what the note has in the cell `el` shows. */
function drawCell(view: EditorView, el: HTMLElement): void {
  const start = el.isConnected ? cellStart(view, el) : null;
  const model = start === null ? null : modelAt(view.state, start);
  const ref = cellRefOf(el);
  const cell = model && cellAt(model, ref.row, ref.col);
  if (cell) renderCellInto(el, cell.html, view.state.facet(inlineScanRulesFacet));
}

export class InlineCellSurface implements CellEditingSurface {
  private edit: EditState | null = null;
  private readonly pause = new Pause(WRITE_AFTER);
  private isComposing = false;

  /** Not while a letter is half typed by an input method. */
  private readonly onCompositionStart = (): void => {
    this.isComposing = true;
    this.pause.stop();
  };

  private readonly onCompositionEnd = (): void => {
    this.isComposing = false;
    this.writeSoon();
  };

  private readonly onInput = (): void => {
    const s = this.edit;
    if (!s) return;
    s.cell.text = s.el.textContent ?? "";
    s.cell.caret = caretOffset(s.el) ?? s.cell.text.length;
    this.writeSoon();
  };

  private readonly onSelectionChange = (): void => {
    const s = this.edit;
    if (!s) return;
    const offset = caretOffset(s.el);
    if (offset !== null) s.cell.caret = offset;
  };

  // Focus genuinely leaving the edit (sidebar, chat, another editor) commits
  // it — the boundary-commit model's outermost boundary. Checked a microtask
  // later so intra-table hops (commit→begin refocuses synchronously) and
  // reanchor's restore never observe a transiently blurred element.
  private readonly onFocusOut = (): void => {
    queueMicrotask(() => {
      const s = this.edit;
      if (!s) return;
      const active = s.el.ownerDocument.activeElement;
      if (active === s.el || s.el.contains(active)) return;
      this.commit(s.view);
    });
  };

  // CM6 history is the canonical undo (ADR 0001): the cell keeps NO undo
  // stack of its own. Mid-edit undo deterministically reverts to the text the
  // edit began with; committed steps belong to the main editor's history.
  private readonly onBeforeInput = (event: InputEvent): void => {
    if (!event.inputType.startsWith("history")) return;
    event.preventDefault();
    const s = this.edit;
    if (!s || event.inputType !== "historyUndo") return;
    s.cell.text = s.cell.original;
    s.el.textContent = s.cell.text;
    this.placeCaret(s.cell.text.length);
    this.writeSoon();
  };

  begin(view: EditorView, tableFrom: number, ref: CellRef, caret = 0): boolean {
    this.cancel();
    if (view.state.readOnly) return false;
    const el = cellElement(view, tableFrom, ref);
    const cell = EditedCell.at(view.state, tableFrom, ref, caret);
    if (!el || !cell) return false;
    this.edit = { view, cell, el };
    this.attach(el);
    return true;
  }

  active(): ActiveEdit | null {
    const s = this.edit;
    return s ? { ref: s.cell.ref, text: s.cell.text, caret: s.cell.caret } : null;
  }

  editingElement(): HTMLElement | null {
    return this.edit?.el ?? null;
  }

  placeCaret(offset: number): void {
    const s = this.edit;
    if (!s) return;
    s.cell.caret = Math.max(0, Math.min(offset, s.cell.text.length));
    setCaret(s.el, s.cell.caret);
  }

  anchor(): number | null {
    return this.edit?.cell.tableFrom ?? null;
  }

  follow(update: ViewUpdate): void {
    const s = this.edit;
    if (!s || s.cell.follow(update)) return;
    this.teardown();
    drawCell(update.view, s.el);
    stopTyping(update.view);
  }

  reanchor(view: EditorView): void {
    const s = this.edit;
    if (!s) return;
    const el = cellElement(view, s.cell.tableFrom, s.cell.ref);
    if (!el) return;
    const clobbered =
      el !== s.el ||
      el.textContent !== s.cell.text ||
      el.getAttribute("contenteditable") !== "plaintext-only";
    if (el !== s.el) {
      s.el.removeEventListener("input", this.onInput);
      s.el.removeEventListener("beforeinput", this.onBeforeInput);
      s.el.removeEventListener("focusout", this.onFocusOut);
      s.el.removeEventListener("compositionstart", this.onCompositionStart);
      s.el.removeEventListener("compositionend", this.onCompositionEnd);
      el.addEventListener("input", this.onInput);
      el.addEventListener("beforeinput", this.onBeforeInput);
      el.addEventListener("focusout", this.onFocusOut);
      el.addEventListener("compositionstart", this.onCompositionStart);
      el.addEventListener("compositionend", this.onCompositionEnd);
      s.el.removeAttribute("contenteditable");
      drawCell(view, s.el);
      s.el = el;
      // The letter that was half typed went with the old element.
      if (this.isComposing) this.onCompositionEnd();
    }
    if (clobbered) {
      this.applyEditableState(el, s);
    } else if (el.ownerDocument.activeElement !== el || caretOffset(el) !== s.cell.caret) {
      el.focus();
      setCaret(el, s.cell.caret);
    }
  }

  caretInNote(view: EditorView): number | null {
    return this.edit?.cell.caretInNote(view.state) ?? null;
  }

  resume(view: EditorView, pos: number): boolean {
    const place = cellCaretAt(view.state, pos);
    return place !== null && this.begin(view, place.tableFrom, place.ref, place.caret);
  }

  write(view: EditorView): void {
    const s = this.edit;
    const change = s?.cell.write(view.state);
    if (change) view.dispatch({ changes: change, userEvent: "input.table.cell" });
  }

  commit(view: EditorView): void {
    const s = this.edit;
    if (!s) return;
    const change = s.cell.write(view.state);
    this.teardown();
    if (change) view.dispatch({ changes: change, userEvent: "input.table.cell" });
    // The table draws only what it knows to have changed.
    drawCell(view, s.el);
  }

  cancel(): void {
    const s = this.edit;
    if (!s) return;
    this.teardown();
    drawCell(s.view, s.el);
  }

  private attach(el: HTMLElement): void {
    const s = this.edit;
    if (!s) return;
    s.view.dom.classList.add("cm-tablev2-editing");
    this.applyEditableState(el, s);
    el.addEventListener("input", this.onInput);
    el.addEventListener("beforeinput", this.onBeforeInput);
    el.addEventListener("focusout", this.onFocusOut);
    el.addEventListener("compositionstart", this.onCompositionStart);
    el.addEventListener("compositionend", this.onCompositionEnd);
    el.ownerDocument.addEventListener("selectionchange", this.onSelectionChange);
  }

  private applyEditableState(el: HTMLElement, s: EditState): void {
    el.textContent = s.cell.text;
    el.setAttribute("contenteditable", "plaintext-only");
    el.focus();
    setCaret(el, s.cell.caret);
  }

  private writeSoon(): void {
    const view = this.edit?.view;
    if (view && !this.isComposing) this.pause.restart(() => this.write(view));
  }

  private teardown(): void {
    const s = this.edit;
    if (!s) return;
    this.pause.stop();
    this.isComposing = false;
    s.view.dom.classList.remove("cm-tablev2-editing");
    s.el.removeEventListener("input", this.onInput);
    s.el.removeEventListener("beforeinput", this.onBeforeInput);
    s.el.removeEventListener("focusout", this.onFocusOut);
    s.el.removeEventListener("compositionstart", this.onCompositionStart);
    s.el.removeEventListener("compositionend", this.onCompositionEnd);
    s.el.ownerDocument.removeEventListener("selectionchange", this.onSelectionChange);
    s.el.removeAttribute("contenteditable");
    this.edit = null;
  }
}
