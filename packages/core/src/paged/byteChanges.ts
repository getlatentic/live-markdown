import type { Transaction } from "@codemirror/state";

import type { Change } from "./fileHistory";
import type { Held } from "./held";
import { ownString } from "./ownLines";
import { utf8Length } from "./utf8";

/** An edit as the source takes it: bytes of the file, and the text for them. */
export interface FileEdit {
  from: number;
  to: number;
  text: string;
}

export interface ByteChange {
  /** The place in the document before the change, and how many characters
   *  were put there. */
  from: number;
  to: number;
  chars: number;
  /** The change in the file before any of the others. */
  edit: FileEdit;
  /** What takes it back, placed in the file after all of them. */
  back: Change;
}

/** The changes of `tr` in bytes of the file, ascending. `held` is as before
 *  it. Text is counted once, from the window the first change is in,
 *  however many changes there are. */
export function byteChanges(tr: Transaction, held: Held): ByteChange[] {
  const { doc } = tr.startState;
  const changes: ByteChange[] = [];
  let last: { pos: number; byte: number } | null = null;
  let moved = 0;
  tr.changes.iterChanges((from, to, _fromAfter, _toAfter, inserted) => {
    const text = inserted.toString();
    const removed = doc.sliceString(from, to);
    last ??= held.startAbove(from);
    const byteFrom = last.byte + utf8Length(doc.sliceString(last.pos, from));
    const byteTo = byteFrom + utf8Length(removed);
    const added = utf8Length(text);
    changes.push({
      from,
      to,
      chars: text.length,
      edit: { from: byteFrom, to: byteTo, text },
      back: { from: byteFrom + moved, to: byteFrom + moved + added, before: ownString(removed) },
    });
    last = { pos: to, byte: byteTo };
    moved += added - (byteTo - byteFrom);
  });
  return changes;
}
