/**
 * One document of an editor, kept the same as the shared copy of its text.
 *
 * Typing shows here at once and is then pushed. When other edits came first,
 * the copy refuses: this document takes those, moves its own over them and
 * pushes again. One push is on its way at a time, and what is typed meanwhile
 * goes with the next. The document stays in step while another is on screen.
 *
 * The host makes one for each document an editor shows, gives it to the editor,
 * and closes it. Several editors showing one text have one each.
 */

import { collab, getSyncedVersion, receiveUpdates, sendableUpdates, type Update } from "@codemirror/collab";
import { ChangeSet, EditorState, StateEffect, type ChangeSpec, type Extension, type Text, type Transaction } from "@codemirror/state";
import { EditorView, ViewPlugin, type PluginValue } from "@codemirror/view";

import { commitHeldInput } from "../codemirror/core/heldInput";
import { textChange } from "../codemirror/core/textDiff";
import { TAKE_BACK_AFTER } from "../codemirror/interaction/composition";
import { dispatchSteadily } from "./steadyScroll";
import type { Pushed, SharedCopy, SharedNews, SharedSnapshot, SharedUpdate } from "./sharedCopy";

export interface SharedDocumentEvents {
  /** The front matter changed. */
  onHead?: (head: string) => void;
  /** The copy could not be reached. The text typed here is kept, and is pushed
   *  with the next edit. */
  onError?: (error: unknown) => void;
}

const NOBODY = "";

export class SharedDocument {
  /** The front matter, with the line breaks after it. */
  head: string;

  private view: EditorView | null = null;
  /** The state while no view has it. */
  private hidden: EditorState | null = null;
  private builtFor: object | null = null;
  /** The shared text at the version this document has, without what is typed
   *  here and not confirmed. */
  private base: Text;
  /** How many edits typed here the copy is known to have. */
  private confirmed = 0;
  /** What came while there was no way to take it: a push was on its way, or an
   *  input method was open. */
  private news: SharedNews[] = [];
  private working: Promise<void> | null = null;
  /** Edits were missed, and not yet had. */
  private isBehind = false;
  private isComposing = false;
  /** A push was refused while an input method was open: the next has to wait. */
  private isRefused = false;
  private isClosed = false;
  private readonly stopListening: () => void;

  constructor(
    private readonly copy: SharedCopy,
    private readonly events: SharedDocumentEvents = {},
  ) {
    this.head = copy.start.head;
    this.base = EditorState.create({ doc: copy.start.body }).doc;
    this.stopListening = copy.listen((news) => {
      this.news.push(news);
      void this.sync();
    });
  }

  private get extension(): Extension {
    return [
      collab({ startVersion: this.copy.start.version, clientID: String(this.copy.view) }),
      EditorView.updateListener.of((update) => {
        if (update.view === this.view && update.docChanged) void this.sync();
      }),
      ViewPlugin.define(({ dom }) => this.watchInputMethod(dom)),
    ];
  }

  /** The text with every edit so far, without the front matter. */
  get body(): string {
    return this.state.doc.toString();
  }

  private get state(): EditorState {
    const state = this.view?.state ?? this.hidden;
    if (!state) throw new Error("The shared document was never shown");
    return state;
  }

  private get wasShown(): boolean {
    return this.view !== null || this.hidden !== null;
  }

  /** The state to put in a view, before {@link shownIn}. `extensions` are built
   *  again for another `build`; the caret and undo stay. */
  stateFor(build: object, extensions: () => Extension[]): EditorState {
    // The view that has it now may hold text its state lacks.
    if (this.view) commitHeldInput(this.view);
    if (!this.wasShown) {
      this.hidden = EditorState.create({ doc: this.base, extensions: [this.extension, ...extensions()] });
    } else if (this.builtFor !== build) {
      this.hidden = this.state.update({ effects: StateEffect.reconfigure.of([this.extension, ...extensions()]) }).state;
      this.view = null;
    }
    this.builtFor = build;
    return this.state;
  }

  /** `view` has the state from now on. */
  shownIn(view: EditorView): void {
    this.view = view;
    this.hidden = null;
    void this.sync();
  }

  /** `view` goes, or another document takes it. This one goes on in step. */
  hide(view: EditorView): void {
    // Another view may have it by now.
    if (this.view !== view) return;
    this.hidden = this.view.state;
    this.view = null;
    void this.sync();
  }

  /** Makes an edit as if it were typed here. {@link stateFor} comes first. */
  edit(changes: ChangeSpec): void {
    this.apply(this.state.update({ changes }));
    void this.sync();
  }

  /** Whether the copy has all that is typed here, and this all the copy told of. */
  get isSettled(): boolean {
    if (this.isBehind) return false;
    if (!this.wasShown) return this.news.length === 0;
    return sendableUpdates(this.state).length === 0 && this.news.length === 0;
  }

  /** Pushes what is typed here. Ask {@link isSettled} whether it got there. */
  settle(): Promise<void> {
    return this.sync();
  }

  /** Nothing is pushed or taken in after this. */
  close(): void {
    this.isClosed = true;
    this.stopListening();
  }

  /** One run at a time. A caller that comes during one gets its end. It starts
   *  after the caller is done: an edit taken in while the editor still tells
   *  its parts of another would reach them in the wrong order. */
  private sync(): Promise<void> {
    this.working ??= Promise.resolve().then(() => this.run()).then(
      () => {
        this.working = null;
        // Something came as the run ended.
        if (this.hasWork) return this.sync();
      },
      (error: unknown) => {
        this.working = null;
        this.events.onError?.(error);
      },
    );
    return this.working;
  }

  /** What is typed goes out while an input method is open. Nothing is taken in:
   *  it would break off the letter that is half typed. */
  private async run(): Promise<void> {
    while (this.hasWork) {
      if (!this.isComposing) this.takeNews();
      const { state } = this;
      const version = getSyncedVersion(state);
      const typed = sendableUpdates(state).map(({ changes }) => changes.toJSON());
      if (typed.length > 0) this.take(await this.copy.push(version, typed), typed.length);
      else if (this.isBehind) this.take(await this.copy.since(version), 0);
    }
  }

  private get hasWork(): boolean {
    if (this.isClosed || !this.wasShown) return false;
    return this.isComposing ? !this.isRefused && sendableUpdates(this.state).length > 0 : !this.isSettled;
  }

  /** In the capture phase: the text of a table cell is not CodeMirror's, and
   *  its events go no further. */
  private watchInputMethod(dom: HTMLElement): PluginValue {
    let ending: ReturnType<typeof setTimeout> | undefined;
    const start = (): void => {
      clearTimeout(ending);
      this.isComposing = true;
    };
    const end = (): void => {
      // The letter is in the document after this event, and its place is taken
      // back when there is none.
      clearTimeout(ending);
      ending = setTimeout(() => {
        this.isComposing = false;
        this.isRefused = false;
        void this.sync();
      }, TAKE_BACK_AFTER + 10);
    };
    dom.addEventListener("compositionstart", start, true);
    dom.addEventListener("compositionend", end, true);
    return {
      destroy: () => {
        clearTimeout(ending);
        dom.removeEventListener("compositionstart", start, true);
        dom.removeEventListener("compositionend", end, true);
        this.isComposing = false;
        this.isRefused = false;
      },
    };
  }

  /** Takes what was told of in turn, up to where some of it was missed. */
  private takeNews(): void {
    const version = () => getSyncedVersion(this.state);
    const waiting = this.news.sort((a, b) => a.from - b.from);
    this.news = [];
    for (const { from, updates } of waiting) {
      if (from > version()) {
        this.isBehind = true;
        return;
      }
      this.receive(updates.slice(version() - from));
    }
  }

  private take(answer: Pushed, sent: number): void {
    if (this.isClosed) return;
    if (answer.kind === "taken") {
      this.confirm(answer.version, sent);
      return;
    }
    this.isBehind = this.isComposing;
    if (this.isComposing) this.isRefused = true;
    else if (answer.kind === "behind") this.hear(answer.updates, sent);
    else this.startAgain(answer.snapshot, answer.taken);
  }

  /** Nothing else was taken between what was sent and the version it was sent
   *  against. */
  private confirm(version: number, sent: number): void {
    const mine = sendableUpdates(this.state).slice(0, sent);
    this.receive(mine.map(({ changes }) => ({ by: this.copy.view, edits: changes.toJSON() })));
    // The copy made an edit of its own after them.
    if (version > getSyncedVersion(this.state)) this.news.push({ from: version, updates: [] });
  }

  private hear(updates: SharedUpdate[], sent: number): void {
    // Refused with nothing to show for it, the push would go round for ever.
    if (updates.length === 0 && sent > 0) throw new Error("The shared copy refused an edit and gave no reason");
    this.receive(updates);
  }

  /** The edits missed are gone, so the whole text is taken as one. */
  private startAgain(snapshot: SharedSnapshot, taken: number): void {
    const mine = sendableUpdates(this.state).slice(0, taken - this.confirmed);
    this.receive(mine.map(({ changes }) => ({ by: this.copy.view, edits: changes.toJSON() })));
    const missed = snapshot.version - getSyncedVersion(this.state);
    if (missed <= 0) return;
    const { base } = this;
    const change = textChange(base.toString(), snapshot.body);
    const all: SharedUpdate = { by: null, edits: ChangeSet.of(change ?? [], base.length).toJSON(), head: snapshot.head };
    // Each update raises the version by one.
    const none: SharedUpdate = { by: null, edits: ChangeSet.empty(snapshot.body.length).toJSON() };
    this.receive([all, ...Array.from({ length: missed - 1 }, () => none)]);
  }

  private receive(updates: SharedUpdate[]): void {
    if (updates.length === 0) return;
    const own = String(this.copy.view);
    const taken: Update[] = updates.map(({ by, edits }) => ({ clientID: by === null ? NOBODY : String(by), changes: ChangeSet.fromJSON(edits) }));
    this.apply(receiveUpdates(this.state, taken));
    this.base = taken.reduce((text, { changes }) => changes.apply(text), this.base);
    this.confirmed += taken.filter(({ clientID }) => clientID === own).length;
    const head = updates.map((update) => update.head).filter((found) => found !== undefined).pop();
    if (head === undefined || head === this.head) return;
    this.head = head;
    this.events.onHead?.(head);
  }

  private apply(transaction: Transaction): void {
    if (this.view) dispatchSteadily(this.view, transaction);
    else this.hidden = transaction.state;
  }
}
