/**
 * @browser: a press beside a line's text, with the pointer moving a little
 * before it is let go. The two places it passes can stand on either side of
 * the hidden marker, which must not leave the marker selected.
 */

import type { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { createMarkdownEditor } from "../../createMarkdownEditor";

const NOTE = "# Head\n\n- item\n- [ ] task\n\n> quoted\n\nlast line";

let close: (() => void) | null = null;

afterEach(() => {
  close?.();
  close = null;
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

function open(value: string): EditorView {
  const parent = document.body.appendChild(document.createElement("div"));
  parent.style.cssText = "width:600px;padding:40px";
  const editor = createMarkdownEditor(parent, { value, mode: "wysiwyg", onChange: () => {} });
  close = () => {
    editor.destroy();
    parent.remove();
  };
  editor.view.focus();
  return editor.view;
}

interface Point {
  x: number;
  y: number;
}

async function press(view: EditorView, path: Point[]): Promise<void> {
  const fire = (type: string, { x, y }: Point, buttons: number) => {
    const target = type === "mousedown" ? (document.elementFromPoint(x, y) ?? view.contentDOM) : document;
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons, detail: 1 }));
  };
  fire("mousedown", path[0], 1);
  for (const point of path.slice(1)) fire("mousemove", point, 1);
  fire("mouseup", path[path.length - 1], 0);
  await settled();
}

/** Whether a press here is on the line itself, not beside it or on a checkbox. */
const onLine = ({ x, y }: Point): boolean => {
  const target = document.elementFromPoint(x, y);
  return target !== null && target.closest(".cm-line") !== null && !target.closest("input, button");
};

const middle = (view: EditorView, pos: number): Point => {
  const { left, top, bottom } = view.coordsAtPos(pos, 1)!;
  return { x: left, y: (top + bottom) / 2 };
};

it.each(["Head", "item", "task", "quoted"])("beside %j the caret rests at the text", async (word) => {
  const view = open(NOTE);
  await settled();
  const text = NOTE.indexOf(word);
  const { x, y } = middle(view, text);
  const wrong: string[] = [];
  let pressed = 0;
  for (let left = 1; left <= 40; left++) {
    if (!onLine({ x: x - left, y })) continue;
    for (const move of [0, 1, 2, -2]) {
      pressed++;
      view.dispatch({ selection: { anchor: NOTE.length } });
      await press(view, [{ x: x - left, y }, { x: x - left + move, y }]);
      const { anchor, head } = view.state.selection.main;
      if (anchor !== text || head !== text) wrong.push(`${left} px left, moved ${move}: ${anchor}-${head}`);
    }
  }
  expect(wrong).toEqual([]);
  expect(pressed).toBeGreaterThan(0);
});

it("a drag from beside the text into it selects from the marker on", async () => {
  const view = open(NOTE);
  await settled();
  const text = NOTE.indexOf("item");
  const start = middle(view, text);
  await press(view, [{ x: start.x - 12, y: start.y }, { x: start.x - 5, y: start.y }, middle(view, text + 2)]);
  const { from, to } = view.state.selection.main;
  expect(from).toBeLessThanOrEqual(text);
  expect(to).toBe(text + 2);
});
