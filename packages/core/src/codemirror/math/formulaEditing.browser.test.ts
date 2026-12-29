/** @browser: picking and opening a drawn formula with a real pointer and keys. */
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";
import { mathTypesettingSettled } from "./mathWidget";
import { formulaEditing, type OpenFormula } from "./formulaEditing";

const NOTE = "Some text $x^2$ and more.\n\n$$\n\\frac{1}{n}\n$$\n\nThe end.\n";
const INLINE = "$x^2$";
const BLOCK = "$$\n\\frac{1}{n}\n$$";

const open = vi.fn<OpenFormula>();
let host: HTMLElement;
let editor: MarkdownEditor;

beforeEach(async () => {
  open.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  editor = createMarkdownEditor(host, { value: NOTE, onChange: () => {}, extensions: [formulaEditing(open)] });
  await vi.waitFor(() => expect(host.querySelector(".cm-math-block")).not.toBeNull());
  await mathTypesettingSettled();
});

afterEach(() => {
  editor.destroy();
  host.remove();
});

const drawn = (selector: string): HTMLElement => host.querySelector<HTMLElement>(selector)!;
const selected = (): string => editor.view.state.sliceDoc(editor.view.state.selection.main.from, editor.view.state.selection.main.to);

it.each([
  [".cm-math-inline", INLINE],
  [".cm-math-block", BLOCK],
])("a click on %s selects it and opens nothing", async (selector, source) => {
  await userEvent.click(drawn(selector));
  expect(selected()).toBe(source);
  expect(open).not.toHaveBeenCalled();
});

it.each([
  [".cm-math-inline", { tex: "x^2", ownLine: false }],
  [".cm-math-block", { tex: "\\frac{1}{n}", ownLine: true }],
])("a double-click on %s opens it once", async (selector, formula) => {
  await userEvent.dblClick(drawn(selector));
  expect(open).toHaveBeenCalledTimes(1);
  expect(open.mock.calls[0][1]).toMatchObject(formula);
  expect(editor.getValue()).toBe(NOTE);
});

it("Enter opens the formula selected, and changes nothing", async () => {
  await userEvent.click(drawn(".cm-math-inline"));
  await userEvent.keyboard("{Enter}");
  expect(open).toHaveBeenCalledTimes(1);
  expect(editor.getValue()).toBe(NOTE);
});

it("Enter in the text is still a new line", async () => {
  editor.view.focus();
  editor.view.dispatch({ selection: { anchor: 4 } });
  await userEvent.keyboard("{Enter}");
  expect(open).not.toHaveBeenCalled();
  expect(editor.getValue()).not.toBe(NOTE);
});

it.each([
  [".cm-math-inline", INLINE],
  [".cm-math-block", BLOCK],
])("Backspace takes %s, selected by a click, whole", async (selector, source) => {
  await userEvent.click(drawn(selector));
  await userEvent.keyboard("{Backspace}");
  expect(editor.getValue()).not.toContain("$".repeat(source.startsWith("$$") ? 2 : 1) + source.replace(/^\$+/, ""));
  expect(editor.getValue()).toContain("Some text");
});
