/** A drag as the browser sends it: the text it carries is the note's source,
 *  and where it lands is a place on the page. */
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { marked, mount, unmount } from "../lineKeys/drive";

let view: EditorView | null = null;

afterEach(() => {
  if (view) unmount(view);
  view = null;
});

/** Drags the selection of `before` to the place in front of `word`. */
function drag(before: string, word: string, after = 0): string {
  view = mount(before);
  const at = view.state.doc.toString().indexOf(word) + after;
  const { left, top, bottom } = view.coordsAtPos(at)!;
  const dataTransfer = new DataTransfer();
  const send = (type: string) =>
    view!.contentDOM.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: left + 0.5, clientY: (top + bottom) / 2 }));
  send("dragstart");
  send("drop");
  send("dragend");
  return marked(view);
}

it("a bullet joins the sentence it is dropped in", () => {
  expect(drag("Hello you\n\n«- one\n»- two", "lo you")).toBe("Hel«one»lo you\n\n- two");
});

it("an item goes under the one it is dropped at the end of", () => {
  expect(drag("«1. first\n»2. second\n3. third", "third", 5)).toBe("1. second\n2. third\n«3. first»");
});

it("bold text keeps its style", () => {
  expect(drag("say «**loud**» now\n\nother words", "words")).toBe("say  now\n\nother **«loud»**words");
});
