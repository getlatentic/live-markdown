/** The actions a browser starts: the events it sends, sent by hand. */

import { type Command, type EditorView, keymap } from "@codemirror/view";

import { COPIED_FROM } from "../clipboard/copiedFrom";
import { parseWhole } from "../core/editorTestHarness";
import { placesIn } from "./notes";
import type { Pasted } from "../lineKeys/drive";

/** Runs what is bound to `chord`, by its name on a Mac. */
export function press(view: EditorView, chord: string): void {
  const wanted = chordOf(chord);
  const bound: Command[] = [];
  for (const { mac, key, run, shift } of view.state.facet(keymap).flat()) {
    const name = mac ?? key;
    if (!name) continue;
    if (run && chordOf(name) === wanted) bound.push(run);
    if (shift && chordOf(`Shift-${name}`) === wanted) bound.push(shift);
  }
  if (bound.length === 0) throw new Error(`${chord} is not bound`);
  bound.some((run) => run(view));
  parseWhole(view);
}

/** The keys of a chord, in one order. */
export const chordOf = (name: string): string => {
  const parts = name.split("-");
  return [...parts.slice(0, -1).sort(), parts[parts.length - 1]].join("-");
};

/** What the clipboard then holds. */
function clip(view: EditorView, kind: "copy" | "cut"): Pasted {
  const held = new Map<string, string>();
  const event = new Event(kind, { bubbles: true, cancelable: true });
  const clipboardData = { setData: (type: string, text: string) => held.set(type, text), clearData: () => held.clear(), getData: (type: string) => held.get(type) ?? "" };
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  view.contentDOM.dispatchEvent(event);
  parseWhole(view);
  return { text: held.get("text/plain") ?? "", from: held.get(COPIED_FROM) };
}

export const cut = (view: EditorView): Pasted => clip(view, "cut");
export const copied = (view: EditorView): Pasted => clip(view, "copy");

/** Text an input method puts in, which no typing rule sees. */
export function compose(view: EditorView, text: string): void {
  view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  view.dispatch(view.state.replaceSelection(text), { userEvent: "input.type.compose" });
  parseWhole(view);
}

/** The word at the caret put right by the system. */
export function autocorrect(view: EditorView, text: string): void {
  const { main } = view.state.selection;
  const word = main.empty ? view.state.wordAt(main.head) : null;
  if (!word) return;
  view.dispatch({ changes: { from: word.from, to: word.to, insert: text }, userEvent: "input.type" });
  parseWhole(view);
}

/** The selection dragged to the first or the last place text can stand. */
export function drop(view: EditorView, to: "start" | "end"): void {
  const { state } = view;
  const { main } = state.selection;
  if (main.empty) return;
  const doc = state.doc.toString();
  const letters = placesIn(doc).filter((place) => place.from === place.to).map(({ from }) => from).sort((a, b) => a - b);
  const at = letters[to === "start" ? 0 : letters.length - 1];
  if (at >= main.from && at <= main.to) return;
  const insert = state.sliceDoc(main.from, main.to);
  const changes = state.changes([{ from: main.from, to: main.to }, { from: at, insert }]);
  view.dispatch({ changes, selection: { anchor: changes.mapPos(at, -1), head: changes.mapPos(at, 1) }, userEvent: "move.drop" });
  parseWhole(view);
}
