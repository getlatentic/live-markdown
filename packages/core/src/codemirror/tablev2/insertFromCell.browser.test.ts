/** @browser: what is put in while the caret is in a cell of a table. */

import { ensureSyntaxTree } from "@codemirror/language";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";
import { caretToEditor, typeAtCaret } from "../core/heldInput";
import { blockCommands } from "../format/blockCommands";
import { formulaToPut, putFormula } from "../math/formula";

const TABLE = "| Name | Role |\n| - | - |\n| Ada | a\\|b |";
const NOTE = `Intro\n\n${TABLE}\n\nEnd`;

let editor: MarkdownEditor;
let parent: HTMLElement;

beforeEach(async () => {
  parent = document.body.appendChild(document.createElement("div"));
  editor = createMarkdownEditor(parent, { value: NOTE, onChange: () => {} });
  ensureSyntaxTree(editor.view.state, NOTE.length, 5000);
  editor.view.dispatch({ selection: { anchor: NOTE.length } });
  await expect.poll(() => cells().length).toBe(4);
});

afterEach(() => {
  editor.destroy();
  parent.remove();
});

const cells = (): HTMLElement[] => [...editor.view.dom.querySelectorAll<HTMLElement>("[data-row][data-col]")];
const text = (): string => editor.view.state.doc.toString();

/** Types at the end of the cell `at`. */
async function typeIn(at: number, typed: string): Promise<void> {
  const el = cells()[at];
  const { right, top, height } = el.getBoundingClientRect();
  const press = { bubbles: true, cancelable: true, button: 0, clientX: right - 1, clientY: top + height / 2 };
  el.dispatchEvent(new MouseEvent("mousedown", press));
  el.dispatchEvent(new MouseEvent("mouseup", press));
  await userEvent.keyboard(typed);
}

it("puts a formula in the cell, and typing goes on behind it", async () => {
  await typeIn(2, " x");
  caretToEditor(editor.view);
  expect(putFormula(editor.view, { ...formulaToPut(editor.view.state), tex: "|n|" })).toBe(true);
  typeAtCaret(editor.view);
  await userEvent.keyboard("!");
  await expect.poll(text).toBe(NOTE.replace("Ada", "Ada x$\\vert n\\vert$!"));
});

it("goes on in the cell, past a pipe in its text, when nothing is put in", async () => {
  await typeIn(3, "c");
  caretToEditor(editor.view);
  typeAtCaret(editor.view);
  await userEvent.keyboard("d");
  await expect.poll(text).toBe(NOTE.replace("a\\|b", "a\\|bcd"));
});

it.each([
  ["insertDivider", "---"],
  ["insertTable", "| Header | Header |\n| --- | --- |\n| Cell | Cell |"],
  ["toggleCodeBlock", "```\n\n```"],
] as const)("%s goes under the table", async (name, block) => {
  await typeIn(2, "!");
  blockCommands[name](editor.view);
  expect(text()).toBe(`Intro\n\n${TABLE.replace("Ada", "Ada!")}\n\n${block}\n\nEnd`);
});

it("puts a formula on its own line under the table", async () => {
  await typeIn(2, "!");
  caretToEditor(editor.view);
  expect(putFormula(editor.view, { tex: "x", ownLine: true })).toBe(true);
  expect(text()).toBe(`Intro\n\n${TABLE.replace("Ada", "Ada!")}\n\n$$\nx\n$$\n\nEnd`);
});

it.each(["toggleHeading1", "toggleBulletList", "toggleBlockquote"] as const)("%s changes no other line", async (name) => {
  await typeIn(2, "!");
  blockCommands[name](editor.view);
  await expect.poll(text).toBe(NOTE.replace("Ada", "Ada!"));
});
