import type { ChangeSet, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** The effect that keeps the line at the top of the page where it is
 *  through `changes`. The editor's own snapshot does this, except at the
 *  very start of the document: text added above its first line would stay
 *  on screen, and the line the user was on would be pushed below it. */
export function inPlace(view: EditorView, changes: ChangeSet): StateEffect<unknown> | undefined {
  const { scrollTop } = view.scrollDOM;
  const top = view.lineBlockAtHeight(scrollTop);
  if (top.from > 0) return view.scrollSnapshot().map(changes);
  return EditorView.scrollIntoView(changes.mapPos(top.from, 1), { y: "start", yMargin: top.top - scrollTop });
}
