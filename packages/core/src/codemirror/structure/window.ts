/**
 * The lines a key reads: its own lines and the items marked on them, and
 * the line with text on each side. An edit can change lines further on, as
 * when the items after a new one count on or a paragraph takes in the
 * lines after it. Where it changes the line at the window's edge, or a list
 * that goes on past it, the window grows on that side to the end of the
 * list that line is in, or doubles where that is less, and the key runs
 * again: the work follows what changes, not the size of the document.
 */

import type { EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";

/** Lines of a document, from `first` to `last`, numbered from 1. */
export interface Lines {
  first: number;
  last: number;
}

/** The edit changes the line at the window's edge on `side`. */
export interface Grow {
  grow: "above" | "below";
}

export const isGrow = (result: object | null): result is Grow => result !== null && "grow" in result;

/** `attempt` in a window around `own`, grown until it settles. */
export function inGrowingWindow<T extends object>(state: EditorState, own: Lines, attempt: (window: Lines) => T | Grow | null): T | null {
  let window = snapped(state, { first: own.first - 1, last: itemsEnd(state, own) + 1 });
  for (;;) {
    const result = attempt(window);
    if (!isGrow(result)) return result;
    const next = grown(state, window, result.grow);
    if (next === null) return null;
    window = next;
  }
}

function grown(state: EditorState, window: Lines, side: Grow["grow"]): Lines | null {
  const size = window.last - window.first + 1;
  if (side === "above") {
    if (window.first === 1) return null;
    return snapped(state, { first: Math.min(window.first - size, listAround(state, window.first).first - 1), last: window.last });
  }
  if (window.last === state.doc.lines) return null;
  return snapped(state, { first: window.first, last: Math.max(window.last + size, listAround(state, window.last).last + 1) });
}

/** The lines of the innermost list the line `number` is in; the line
 *  alone where it is in none. */
function listAround(state: EditorState, number: number): Lines {
  const line = state.doc.line(number);
  for (let node = treeAt(state, line.to).resolveInner(line.to, -1); node; node = node.parent!) {
    if (node.name === "BulletList" || node.name === "OrderedList") return { first: state.doc.lineAt(node.from).number, last: state.doc.lineAt(node.to).number };
    if (!node.parent) break;
  }
  return { first: number, last: number };
}

/** `window` inside the document, its edges moved out past empty lines: an
 *  empty line says nothing about how the lines past it read. */
function snapped(state: EditorState, window: Lines): Lines {
  const blank = (n: number) => state.doc.line(n).text.trim() === "";
  let first = Math.max(1, window.first);
  let last = Math.min(state.doc.lines, window.last);
  while (first > 1 && blank(first)) first--;
  while (last < state.doc.lines && blank(last)) last++;
  return { first, last };
}

/** The last line of the items whose markers stand on the lines `own`. */
export function itemsEnd(state: EditorState, own: Lines): number {
  let end = own.last;
  for (let n = own.first; n <= own.last; n++) {
    const line = state.doc.line(n);
    for (let node = treeAt(state, line.to).resolveInner(line.to, -1); ; node = node.parent!) {
      if (node.name === "ListItem" && node.from >= line.from) end = Math.max(end, state.doc.lineAt(node.to).number);
      if (!node.parent) break;
    }
  }
  return end;
}
