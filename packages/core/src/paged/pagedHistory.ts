/** Undo and redo in a paged view: a step whose place is not held is made
 *  after going there. */
import { Annotation, EditorSelection, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import type { FileEdit } from "./byteChanges";
import { type Change, type Direction, FileHistory, type Step } from "./fileHistory";
import type { Held } from "./held";
import { ownLines } from "./ownLines";

/** What the view does for its history. */
interface Pages {
  /** The document covers the bytes `[from, to)` of the file. */
  holds(from: number, to: number): boolean;
  /** Shows those bytes. False when they are more than is held at once. */
  bringIn(from: number, to: number): Promise<boolean>;
  /** Makes edits in the file, whatever is held, one after the other, and
   *  shows the place with `selection`. */
  editSource(edits: readonly FileEdit[], selection: Step["selection"]): Promise<void>;
  /** Runs `task` after what the view is doing now. */
  queued(task: () => Promise<void>): void;
}

/** On the edits that undo and redo make. */
const takenWay = Annotation.define<Direction>();

const placeOf = ({ changes }: Step): [from: number, to: number] => [changes[0].from, changes[changes.length - 1].to];

export class PagedHistory {
  private readonly history = new FileHistory();
  /** Steps asked for that wait for their place to be shown. */
  private waiting = 0;

  constructor(
    private readonly view: EditorView,
    private readonly windows: Held,
    private readonly pages: Pages,
  ) {}

  /** `tr` changed the text, and `changes` take it back. The windows are still
   *  as before it. */
  edited(tr: Transaction, changes: readonly Change[]): void {
    const { doc, selection } = tr.startState;
    const places = (): Step["selection"] => ({ anchor: this.windows.exactByteAt(selection.main.anchor, doc), head: this.windows.exactByteAt(selection.main.head, doc) });
    const way = tr.annotation(takenWay);
    if (way) this.history.taken(way, { changes, selection: places() });
    else this.history.made(changes, places, tr.annotation(Transaction.time) ?? 0, tr.annotation(Transaction.userEvent));
  }

  clear(): void {
    this.history.clear();
  }

  /** Undoes or redoes the next step. False when there is none. */
  take(way: Direction): boolean {
    const step = this.history.next(way);
    if (!step) return false;
    // One asked for while another waits comes after it.
    if (this.waiting === 0 && this.pages.holds(...placeOf(step))) {
      this.make(step, way);
      return true;
    }
    const { edits } = this.history;
    this.waiting += 1;
    this.pages.queued(async () => {
      try {
        await this.takeAfar(way, edits);
      } finally {
        this.waiting -= 1;
      }
    });
    return true;
  }

  /** Goes to the place of the next step and makes it, unless the user has
   *  typed since `edits` were counted: that is not what they asked to take
   *  back. */
  private async takeAfar(way: Direction, edits: number): Promise<void> {
    const step = this.history.next(way);
    if (!step || this.history.edits !== edits) return;
    const isShown = await this.pages.bringIn(...placeOf(step));
    if (this.history.edits !== edits) return;
    if (isShown) this.make(step, way);
    else await this.makeAtSource(step, way);
  }

  /** Makes `step` in the document, as an edit like the user's. */
  private make(step: Step, way: Direction): void {
    const { doc } = this.view.state;
    const changes = step.changes.map(({ from, to, before }) => ({ from: this.windows.exactPosAt(from, doc), to: this.windows.exactPosAt(to, doc), insert: ownLines(before) }));
    // As CodeMirror's own undo: the text was right before, and no rule of the
    // editor's changes it on the way back.
    this.view.dispatch({ changes, annotations: takenWay.of(way), userEvent: way, filter: false });
    const { anchor, head } = step.selection;
    const { doc: after } = this.view.state;
    this.view.dispatch({ selection: EditorSelection.single(this.windows.exactPosAt(anchor, after), this.windows.exactPosAt(head, after)), scrollIntoView: true });
  }

  /** Makes `step` in the file. What it takes out is not read, so it can not
   *  be made the other way again. */
  private async makeAtSource(step: Step, way: Direction): Promise<void> {
    this.history.taken(way, null);
    await this.pages.editSource([...step.changes].reverse().map(({ from, to, before }) => ({ from, to, text: before })), step.selection);
  }
}
