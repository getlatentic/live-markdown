/**
 * A markdown file of any size, shown and edited a few windows at a time.
 * The view holds a run of windows of the file as one document. As the user
 * scrolls toward an edge of it, the next window is added there and the one
 * farthest away is dropped, so the document stays about the same length
 * whatever the size of the file or of what is pasted in it. An edit is made
 * in the document and sent to the source as the bytes of the file it
 * replaces.
 */
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { byteChanges, type FileEdit } from "./byteChanges";
import type { Step } from "./fileHistory";
import { Held } from "./held";
import { inPlace } from "./inPlace";
import { ownLines } from "./ownLines";
import { PagedHistory } from "./pagedHistory";
import { extensionsFor, type PagedViewOptions, SWAP, windowSwap } from "./pagedExtensions";
import { pagedScrollbar, type PagedScrollbar } from "./scrollbar";
import type { PagedSource, PagedWindow } from "./source";
import { utf8Length } from "./utf8";

export type { PagedViewOptions } from "./pagedExtensions";

/** About how many bytes one window is. */
const WINDOW_BYTES = 256 * 1024;
/** The most held once windows out of sight are dropped, in bytes: five of
 *  about that size. */
const MOST_HELD = 1536 * 1024;
/** What is held may grow this far past what was fetched as text is put in,
 *  before the place on screen is fetched anew. */
const ROOM_TO_TYPE = 1024 * 1024;
/** The most fetched to undo an edit on screen. One over more of the file is
 *  undone in the file. */
const MOST_BROUGHT_IN = 1024 * 1024;
/** This near an edge of the document, in characters, the next window is fetched. */
const NEAR_EDGE = 40_000;

export interface PagedMarkdownView {
  readonly view: EditorView;
  /** Shows the text at the byte `byte` of the file. */
  jumpTo(byte: number): Promise<void>;
  /** The bytes of the file the view holds now. */
  held(): { from: number; to: number };
  /** Bytes in the file, with the edits made here. */
  size(): number;
  /** Resolves when every edit made so far is at the source. Await it
   *  before saving. */
  sent(): Promise<void>;
  /** Resolves when no window is being fetched and none is needed. */
  settled(): Promise<void>;
  destroy(): void;
}

class Paged implements PagedMarkdownView {
  readonly view: EditorView;
  private readonly root: HTMLElement;
  private readonly scrollbar: PagedScrollbar;
  private readonly windows = new Held();
  /** Every fetch runs after the one before it, so each sees what the last
   *  one left: a window is never added to text it was not fetched for. */
  private queue: Promise<void> = Promise.resolve();
  private filling = false;
  private wantedJump: number | null = null;
  private closed = false;
  /** Bytes in the file, with the edits made here. */
  private bytes: number;
  /** The edits the source does not have yet, oldest first. */
  private readonly unsent: FileEdit[] = [];
  private readonly history: PagedHistory;
  /** The document is not the source's text until a window is fetched. */
  private stale = false;
  /** Past this many bytes, what is held is fetched anew. */
  private mostHeld = MOST_HELD + ROOM_TO_TYPE;

  constructor(
    parent: HTMLElement,
    private readonly source: PagedSource,
    private readonly options: PagedViewOptions,
  ) {
    this.bytes = source.size;
    this.root = parent.appendChild(document.createElement("div"));
    this.root.className = "cm-paged";
    this.root.style.cssText = "display:flex;flex:1 1 auto;min-height:0;height:100%";
    this.view = new EditorView({
      parent: this.root,
      // A form's edits pass every filter. None may go into text that is not
      // the source's.
      dispatchTransactions: (trs, view) => {
        if (!this.stale || trs.every((tr) => !tr.docChanged || tr.annotation(windowSwap))) view.update(trs);
      },
      state: EditorState.create({
        extensions: [
          ...extensionsFor(options, source.edit !== undefined, {
            takesEdits: () => source.edit !== undefined && !this.stale,
            undo: () => !this.stale && this.history.take("undo"),
            redo: () => !this.stale && this.history.take("redo"),
            toStart: () => void this.jumpTo(0),
            toEnd: () => void this.jumpTo(this.bytes),
          }),
          EditorView.updateListener.of((update) => {
            for (const tr of update.transactions) if (tr.docChanged && !tr.annotation(windowSwap)) this.userEdited(tr);
            if (update.viewportChanged || update.geometryChanged) this.moved();
          }),
        ],
      }),
    });
    this.history = new PagedHistory(this.view, this.windows, {
      holds: (from, to) => this.holds(from, to),
      bringIn: (from, to) => this.bringIn(from, to),
      editSource: (edits, selection) => this.editSource(edits, selection),
      queued: (task) => void this.queued(task),
    });
    this.view.dom.style.cssText = "flex:1 1 auto;min-width:0;height:100%";
    this.view.scrollDOM.addEventListener("scroll", this.moved, { passive: true });
    this.scrollbar = pagedScrollbar((share) => void this.jumpTo(Math.round(share * this.bytes)));
    this.root.appendChild(this.scrollbar.element);
    void this.jumpTo(options.startAt ?? 0);
  }

  held(): { from: number; to: number } {
    return { from: this.windows.from, to: this.windows.to };
  }

  size(): number {
    return this.bytes;
  }

  sent(): Promise<void> {
    return this.queued(() => this.sendEdits());
  }

  jumpTo(byte: number): Promise<void> {
    // The thumb can ask for many places while one is being fetched: only
    // the last one asked for is fetched.
    this.wantedJump = Math.min(Math.max(0, byte), this.bytes);
    return this.queued(async () => {
      if (this.wantedJump === null) return;
      const wanted = this.wantedJump;
      this.wantedJump = null;
      await this.showAt(wanted);
      this.fill();
    });
  }

  async settled(): Promise<void> {
    for (;;) {
      await this.queue;
      await new Promise<void>((resolve) => this.view.requestMeasure({ read: () => resolve() }));
      if (this.closed || (!this.filling && !this.edgeNear() && this.wantedJump === null && this.unsent.length === 0)) return;
      if (this.unsent.length > 0) void this.sent();
      this.fill();
    }
  }

  destroy(): void {
    this.closed = true;
    this.view.scrollDOM.removeEventListener("scroll", this.moved);
    this.scrollbar.destroy();
    this.view.destroy();
    this.root.remove();
  }

  private queued(task: () => Promise<void>): Promise<void> {
    const run = (): Promise<void> => (this.closed ? Promise.resolve() : task());
    this.queue = this.queue.then(run, run);
    return this.queue;
  }

  /** A transaction of the user's changed the text: its changes are kept for
   *  the source, last first. A change does not move the ones above it. */
  private userEdited(tr: Transaction): void {
    const changes = byteChanges(tr, this.windows);
    this.history.edited(tr, changes.map((change) => change.back));
    for (const { from, to, chars, edit, back } of changes.reverse()) {
      this.windows.edited({ from, to, chars }, { from: edit.from, to: edit.to, added: back.to - back.from });
      this.unsent.push(edit);
      this.bytes += back.to - back.from - (edit.to - edit.from);
    }
    void this.sent();
    if (this.windows.to - this.windows.from > this.mostHeld) void this.queued(() => this.fetchAnew());
    this.options.onEdit?.();
  }

  /** Shows the bytes `[from, to)` of the file. */
  private async bringIn(from: number, to: number): Promise<boolean> {
    if (this.holds(from, to)) return true;
    if (to - from > MOST_BROUGHT_IN) return false;
    await this.showAt(from);
    while (!this.closed && !this.holds(from, to)) if (!(await this.extend("below"))) return false;
    return !this.closed;
  }

  private holds(from: number, to: number): boolean {
    return from >= this.windows.from && to <= this.windows.to;
  }

  /** Makes `edits` in the file, whatever is held, and shows the place of the
   *  last. */
  private async editSource(edits: readonly FileEdit[], selection: Step["selection"]): Promise<void> {
    if (this.closed || edits.length === 0) return;
    this.stale = true;
    for (const edit of edits) {
      this.unsent.push(edit);
      this.bytes += utf8Length(edit.text) - (edit.to - edit.from);
    }
    this.options.onEdit?.();
    // Until the text is read again, nothing can be typed: the host is told
    // when it can not be.
    await this.showAt(edits[edits.length - 1].from, selection).catch((error: unknown) => this.options.onEditFailed?.(error));
  }

  /** Sends the edits the source does not have, oldest first, one at a
   *  time. Runs in the queue, so no window is asked for between two. */
  private async sendEdits(): Promise<void> {
    for (let edit = this.unsent[0]; edit && !this.closed; edit = this.unsent[0]) {
      try {
        await this.source.edit?.(edit.from, edit.to, edit.text);
      } catch (error) {
        await this.editFailed(error);
        return;
      }
      this.unsent.shift();
    }
  }

  /** The source refused an edit, so the document is no longer its text.
   *  The edits not sent are dropped and the source's text is shown again. */
  private async editFailed(error: unknown): Promise<void> {
    const top = this.windows.from;
    this.unsent.length = 0;
    this.history.clear();
    this.stale = true;
    this.bytes = this.source.size;
    this.options.onEditFailed?.(error);
    await this.showAt(top);
  }

  /** The window with `byte` in it, as the source has it with every edit
   *  made here. An edit made while it was fetched is sent, and the window
   *  fetched again. */
  private async windowAt(byte: number): Promise<PagedWindow> {
    for (;;) {
      await this.sendEdits();
      const window = await this.source.window(Math.min(byte, this.bytes), WINDOW_BYTES);
      if (this.unsent.length === 0 || this.closed) return window;
    }
  }

  /** Replaces what is held by `window`, with `selection` in bytes of the file
   *  and the line of the byte `top` as far below the top as `offset`. */
  private hold(window: PagedWindow, selection?: Step["selection"], top?: { byte: number; offset: number }): void {
    this.windows.only(window);
    this.stale = false;
    this.mostHeld = Math.max(MOST_HELD, window.to - window.from) + ROOM_TO_TYPE;
    const text = ownLines(window.text);
    const pos = (byte: number): number => this.windows.exactPosAt(byte, text);
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: text },
      selection: selection && EditorSelection.single(pos(selection.anchor), pos(selection.head)),
      effects: top && EditorView.scrollIntoView(pos(top.byte), { y: "start", yMargin: top.offset }),
      annotations: SWAP,
    });
  }

  /**
   * Text was put in until more is held than there is room for: holds only the
   * window with the line at the top of the page in it, and leaves the page
   * and the selection as they are.
   */
  private async fetchAnew(): Promise<void> {
    if (this.windows.to - this.windows.from <= this.mostHeld || this.view.composing) return;
    // The page has moved to where the text was put in.
    await new Promise<void>((resolve) => this.view.requestMeasure({ read: () => resolve() }));
    if (this.closed) return;
    const window = await this.windowAt(this.topLine().byte);
    if (this.closed || this.view.composing) return;
    const { doc, selection } = this.view.state;
    const { anchor, head } = selection.main;
    this.hold(window, { anchor: this.windows.exactByteAt(anchor, doc), head: this.windows.exactByteAt(head, doc) }, this.topLine());
    this.fill();
  }

  /** The line at the top of the page: its byte in the file, and how far below
   *  the top it starts. */
  private topLine(): { byte: number; offset: number } {
    const { scrollTop } = this.view.scrollDOM;
    const line = this.view.lineBlockAtHeight(scrollTop);
    return { byte: this.windows.exactByteAt(line.from, this.view.state.doc), offset: line.top - scrollTop };
  }

  /** Replaces what is held by the window with `byte` in it. */
  private async showAt(byte: number, selection?: Step["selection"]): Promise<void> {
    const window = await this.windowAt(byte);
    if (this.closed) return;
    this.hold(window, selection);
    // The last window of a file can be a few lines: the text above it is
    // fetched before the place is shown, so the page is full.
    if (window.text.length < NEAR_EDGE && this.windows.from > 0) await this.extend("above");
    if (this.closed) return;
    const atEnd = byte >= this.bytes;
    const pos = atEnd ? this.view.state.doc.length : this.view.state.doc.lineAt(Math.min(this.windows.posOf(byte), this.view.state.doc.length)).from;
    this.view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: atEnd ? "end" : "start" }) });
  }

  /** Which edge of the document the view is near, with more of the file beyond it. */
  private edgeNear(): "below" | "above" | null {
    const { from, to } = this.view.viewport;
    if (this.view.state.doc.length - to < NEAR_EDGE && this.windows.to < this.bytes) return "below";
    if (from < NEAR_EDGE && this.windows.from > 0) return "above";
    return null;
  }

  /** Fetches windows until no edge is near, unless a jump is waiting. */
  private fill(): void {
    if (this.filling || !this.edgeNear()) return;
    this.filling = true;
    void this.queued(async () => {
      try {
        for (let edge = this.edgeNear(); edge && this.wantedJump === null && !this.closed; edge = this.edgeNear()) {
          if (!(await this.extend(edge))) break;
        }
      } finally {
        this.filling = false;
      }
    });
  }

  /** Adds the next window at `edge`, and drops those at the other end when
   *  too much is held. What the user is looking at stays in place.
   *  False when there was no more text there. */
  private async extend(edge: "below" | "above"): Promise<boolean> {
    // The source is asked with every edit made so far. One made while the
    // window is fetched is inside the held text, so it changes neither the
    // window's text nor where it joins.
    await this.sendEdits();
    const window = edge === "below" ? await this.source.windowFrom(this.windows.to, WINDOW_BYTES) : await this.source.windowBefore(this.windows.from, WINDOW_BYTES);
    if (this.closed || window.text === "") return false;
    const changes = this.view.state.changes(edge === "below" ? this.addedBelow(window) : this.addedAbove(window));
    // A caret at the start of the document goes with its line, below the text
    // added above.
    const selection = edge === "above" ? this.view.state.selection.map(changes, 1) : undefined;
    this.view.dispatch({ changes, selection, effects: inPlace(this.view, changes), annotations: SWAP });
    return true;
  }

  private addedBelow(window: PagedWindow) {
    const { length } = this.view.state.doc;
    this.windows.addBelow(window);
    const dropped = this.windows.dropAbove(MOST_HELD, length - this.view.viewport.from + NEAR_EDGE + window.text.length);
    return [
      { from: 0, to: dropped },
      { from: length, insert: ownLines(window.text) },
    ];
  }

  private addedAbove(window: PagedWindow) {
    const { length } = this.view.state.doc;
    this.windows.addAbove(window);
    const dropped = this.windows.dropBelow(MOST_HELD, window.text.length + this.view.viewport.to + NEAR_EDGE);
    return [
      { from: 0, insert: ownLines(window.text) },
      { from: length - dropped, to: length },
    ];
  }

  /** The view scrolled or was laid out again: report the place, and fetch
   *  the next window when an edge is near. */
  private readonly moved = (): void => {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const top = view.lineBlockAtHeight(view.scrollDOM.scrollTop).from;
        const bottom = view.lineBlockAtHeight(view.scrollDOM.scrollTop + view.scrollDOM.clientHeight).to;
        return { top: this.windows.byteAt(top), bottom: this.windows.byteAt(bottom) };
      },
      write: ({ top, bottom }) => {
        const size = Math.max(1, this.bytes);
        this.scrollbar.show(Math.min(1, top / size), Math.min(1, (bottom - top) / size));
        this.options.onMove?.(top);
      },
    });
    this.fill();
  };
}

/** Shows the file `source` reads in `parent`, a few windows at a time. The
 *  text is edited there when the source takes edits. */
export function createPagedMarkdownView(parent: HTMLElement, source: PagedSource, options: PagedViewOptions = {}): PagedMarkdownView {
  return new Paged(parent, source, options);
}
