/** A drag whose first movement is a long one: the pointer leaves the selected
 *  word before the browser says that a drag has started. */
import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { marked, mount, unmount } from "../lineKeys/drive";

let view: EditorView | null = null;

afterEach(() => {
  if (view) unmount(view);
  view = null;
});

const place = (word: string, after: number) => {
  const { left, top, bottom } = view!.coordsAtPos(view!.state.doc.toString().indexOf(word) + after)!;
  return { clientX: left + 0.5, clientY: (top + bottom) / 2 };
};

const mouse = (type: string, at: { clientX: number; clientY: number }, buttons: number) =>
  view!.contentDOM.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, button: 0, buttons, ...at }));

it("carries the selected word and nothing it passed on the way", () => {
  view = mount("- «first» item\n- **bold item** and more\n- third item");
  const dataTransfer = new DataTransfer();
  const drag = (type: string, at: { clientX: number; clientY: number }) =>
    view!.contentDOM.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, ...at }));

  mouse("mousedown", place("first", 2), 1);
  mouse("mousemove", place("bold", 4), 1);
  drag("dragstart", place("bold", 4));
  drag("drop", place("third item", 10));
  drag("dragend", place("third item", 10));

  expect(marked(view)).toBe("-  item\n- **bold item** and more\n- third item«first»");
});

it("a sweep the browser does not make a drag still selects", () => {
  view = mount("«one» two three");
  mouse("mousedown", place("one", 1), 1);
  mouse("mousemove", place("three", 5), 1);
  mouse("mouseup", place("three", 5), 0);
  expect(marked(view)).toBe("o«ne two three»");
});
