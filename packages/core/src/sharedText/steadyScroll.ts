/**
 * Keeps the lines on screen where they are while an edit from elsewhere comes
 * in above them.
 *
 * CodeMirror does this when it scrolls its own box, or has the focus. A host
 * may scroll a box around the editor instead, and the edit then comes from
 * another window, which has the focus.
 */

import type { Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

function scrolledBox(view: EditorView): HTMLElement | null {
  for (let box = view.dom.parentElement; box; box = box.parentElement) {
    if (box.scrollTop > 0) return box;
  }
  return null;
}

/** Where the line that starts at `pos` is on the screen. */
const topOf = (view: EditorView, pos: number): number => view.documentTop + view.lineBlockAt(pos).top;

export function dispatchSteadily(view: EditorView, transaction: Transaction): void {
  const box = view.hasFocus || view.scrollDOM.scrollTop > 0 ? null : scrolledBox(view);
  if (!box) {
    view.dispatch(transaction);
    return;
  }
  const line = view.lineBlockAtHeight(Math.max(0, box.getBoundingClientRect().top - view.documentTop)).from;
  const top = topOf(view, line);
  view.dispatch(transaction);
  const moved = transaction.changes.mapPos(line, 1);
  const { doc } = view.state;
  // Read back: the browser rounds it.
  const steady = (): number => {
    box.scrollTop += topOf(view, moved) - top;
    return box.scrollTop;
  };
  let scrolled = steady();
  // Heights are guesses until the lines are drawn.
  view.requestMeasure({
    key: dispatchSteadily,
    read: () => view.state.doc === doc && box.scrollTop === scrolled,
    write: (isSame) => {
      if (isSame) scrolled = steady();
    },
  });
}
