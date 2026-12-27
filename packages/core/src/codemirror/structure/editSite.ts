/** The place an edit wrote in, what is under it, and the items those lines
 *  are in once it is made. */

import { type ChangeSet, type EditorState, MapMode } from "@codemirror/state";

import type { Container, Item, ModelLine } from "./model";
import { readSpan } from "./read";

/** The edit, and the first line with text below it. */
export interface Site {
  state: EditorState;
  after: EditorState;
  edit: ChangeSet;
  /** The lines the edit writes, in `after`. */
  first: number;
  last: number;
  /** The line below them with text, in `state` and in `after`. */
  below: { was: number; is: number };
  /** The line under the edit, with text or without, in `state`. */
  under: number;
  keepsIndent: boolean;
}

export const isItem = (container: Container): container is Item => container.kind === "item";

export const depthOf = (containers: readonly Container[]): number => containers.filter(isItem).length;

/** The containers of `line` as they are after the edit: the items it leaves
 *  items, those above its lines too. */
export function containersAfter({ state, after, edit }: Site, line: ModelLine, is: readonly ModelLine[]): Container[] {
  const items = new Map<number, Item>();
  for (const { containers } of is) for (const container of containers) if (isItem(container) && container.markAt !== null) items.set(container.markAt, container);
  return line.containers.flatMap((container): Container[] => {
    if (!isItem(container)) return [container];
    // An item that starts on the line itself is written with it.
    if (line.marks.has(container)) return [container];
    const at = container.markAt === null ? null : markAfter(state, after, edit, container.markAt);
    const kept = at === null ? undefined : (items.get(at) ?? itemMarkedAt(after, at));
    return kept ? [kept] : [];
  });
}

export const hasItem = (containers: readonly Container[], item: Container): boolean => containers.some((other) => isItem(other) && isItem(item) && other.markAt === item.markAt);

/** Where the marker at `mark` stands after `edit`: the one written in its
 *  place, or in its column by an edit from above it; null where it goes. */
function markAfter(state: EditorState, after: EditorState, edit: ChangeSet, mark: number): number | null {
  const column = mark - state.doc.lineAt(mark).from;
  let written: number | null = null;
  edit.iterChanges((fromA, toA, fromB, toB, inserted) => {
    if (fromA > mark || toA <= mark) return;
    const own = state.sliceDoc(fromA, mark).trim() === "" ? /^[ \t]*(?=[-*+]|\d+[.)])/.exec(inserted.toString()) : null;
    if (own) written = fromB + own[0].length;
    for (let line = after.doc.lineAt(fromB); line.from < toB; line = after.doc.line(line.number + 1)) {
      const indent = /^[\s>]*(?=[-*+]|\d+[.)])/.exec(line.text)?.[0].length ?? -1;
      const at = line.from + indent;
      if (indent >= 0 && at >= fromB && at < toB && indent === column) written = at;
      if (line.number === after.doc.lines) return;
    }
  });
  return written ?? edit.mapPos(mark, 1, MapMode.TrackAfter);
}

function itemMarkedAt(state: EditorState, at: number): Item | undefined {
  const { number } = state.doc.lineAt(at);
  return [...readSpan(state, number, number).lines[0].marks].find(({ markAt }) => markAt === at);
}
