/**
 * The edits to a file that can be taken back, as places in the file.
 *
 * The view lets go of text as the user moves, so an edit can not be kept as
 * a place in the document: by the time it is undone, the document may hold
 * another part of the file. Edits are undone in the order they were made, so
 * the bytes of the last one are always right as they are.
 */
import { placeOfByte, utf8Length } from "./utf8";

/** Text that was put in: the bytes it is at now, and what was there before. */
export interface Change {
  from: number;
  to: number;
  before: string;
}

/** What one undo takes back. The changes are ascending and apart, all placed
 *  in the text as the step left it. */
export interface Step {
  changes: readonly Change[];
  /** The selection before the step, in bytes of the text before it. */
  selection: { anchor: number; head: number };
}

export type Direction = "undo" | "redo";

const other = (way: Direction): Direction => (way === "undo" ? "redo" : "undo");

/** The most text kept to be put back, in characters. The oldest steps go. */
const MOST_KEPT = 4 * 1024 * 1024;
/** The most steps kept. */
const MOST_STEPS = 1000;
/** Typing goes on in the same step while no longer than this passes, in ms. */
const PAUSE = 500;
const TYPING = /^(input\.type|delete)($|\.)/;

const lengthOf = (step: Step): number => step.changes.reduce((sum, change) => sum + change.before.length, 0);

/** The two as one change, where the later touches the text the earlier put in. */
export function joined(earlier: Change, later: Change): Change | null {
  // What the later one replaced, as bytes of the text the earlier one left.
  const replacedTo = later.from + utf8Length(later.before);
  if (later.from > earlier.to || replacedTo < earlier.from) return null;
  const above = later.before.slice(0, placeOfByte(later.before, Math.max(0, earlier.from - later.from)));
  const below = replacedTo > earlier.to ? later.before.slice(placeOfByte(later.before, earlier.to - later.from)) : "";
  return {
    from: Math.min(earlier.from, later.from),
    to: Math.max(earlier.to, replacedTo) + later.to - replacedTo,
    before: above + earlier.before + below,
  };
}

export class FileHistory {
  private steps: Record<Direction, Step[]> = { undo: [], redo: [] };
  private typedAt = -Infinity;
  /** Counts the user's edits, and every time the history is dropped. */
  edits = 0;

  /** The step `way` takes next. */
  next(way: Direction): Step | undefined {
    return this.steps[way][this.steps[way].length - 1];
  }

  /** The user made an edit. `selection` is asked for only when it starts a
   *  step. */
  made(changes: readonly Change[], selection: () => Step["selection"], time: number, userEvent = ""): void {
    this.edits += 1;
    this.steps.redo = [];
    const last = this.next("undo");
    const goesOn = TYPING.test(userEvent) && time - this.typedAt < PAUSE;
    this.typedAt = time;
    const one = goesOn && last?.changes.length === 1 && changes.length === 1 ? joined(last.changes[0], changes[0]) : null;
    if (last && one) this.steps.undo[this.steps.undo.length - 1] = { ...last, changes: [one] };
    else this.steps.undo.push({ changes, selection: selection() });
    this.forgetOldest();
  }

  /** The next step of `way` was taken. `back` is the step that undoes that,
   *  or null where it is not known: then nothing can be taken the other way. */
  taken(way: Direction, back: Step | null): void {
    this.steps[way].pop();
    if (back) this.steps[other(way)].push(back);
    else this.steps[other(way)] = [];
    this.typedAt = -Infinity;
    this.forgetOldest();
  }

  /** The text is not what the edits left: none of them has a place in it. */
  clear(): void {
    this.steps = { undo: [], redo: [] };
    this.edits += 1;
  }

  /** The older a step, the more steps must be taken before it, so the oldest
   *  of a direction can go and leave the others right. */
  private forgetOldest(): void {
    for (const way of ["redo", "undo"] as const) {
      const steps = this.steps[way];
      let kept = 0;
      let first = steps.length;
      while (first > 0 && steps.length - first < MOST_STEPS && kept + lengthOf(steps[first - 1]) <= MOST_KEPT) {
        first -= 1;
        kept += lengthOf(steps[first]);
      }
      if (first > 0) this.steps[way] = steps.slice(first);
    }
  }
}
