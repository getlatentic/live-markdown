/** @browser: a table cell being typed in, while the note around it changes. */

import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState, StateEffect, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";

const TABLE = "| Name | Role |\n| - | - |\n| Ada | author |\n| Bọ́lá | editor |";
const NOTE = `Intro\n\n${TABLE}\n\nEnd\n`;

let editor: MarkdownEditor;
let parent: HTMLElement;
let saved: string[];

beforeEach(async () => {
  parent = document.body.appendChild(document.createElement("div"));
  saved = [];
  editor = createMarkdownEditor(parent, { value: NOTE, filePath: "a.md", onChange: (value) => saved.push(value) });
  ensureSyntaxTree(editor.view.state, NOTE.length, 5000);
  await expect.poll(() => cells().length).toBe(6);
});

afterEach(() => {
  editor.destroy();
  parent.remove();
});

const cells = (): HTMLElement[] => [...editor.view.dom.querySelectorAll<HTMLElement>("[data-row][data-col]")];
const cell = (text: string): HTMLElement => {
  const found = cells().find((el) => el.textContent === text);
  if (!found) throw new Error(`no cell "${text}" in ${cells().map((el) => el.textContent).join(" | ")}`);
  return found;
};
const text = (view: EditorView = editor.view): string => view.state.doc.toString();

/** Types at the end of the cell that has `inside`. */
async function typeIn(inside: string, typed: string): Promise<void> {
  const el = cell(inside);
  const { right, top, height } = el.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, button: 0, clientX: right - 1, clientY: top + height / 2 };
  el.dispatchEvent(new MouseEvent("mousedown", at));
  el.dispatchEvent(new MouseEvent("mouseup", at));
  await userEvent.keyboard(typed);
}

/** Another window puts `insert` in place of `find`. */
function elsewhere(find: string, insert: string): void {
  const from = text().indexOf(find);
  if (from < 0) throw new Error(`no "${find}"`);
  editor.view.dispatch({ changes: { from, to: from + find.length, insert }, annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] });
}

const leaveCell = (): void => {
  (document.activeElement as HTMLElement).blur();
};

it("goes in its own cell when a row comes in above it", async () => {
  await typeIn("editor", "s");
  elsewhere("| Ada | author |\n", "| New | row |\n| Ada | author |\n");
  await userEvent.keyboard("!");
  leaveCell();
  await expect.poll(text).toContain("| Bọ́lá | editors! |");
  expect(text()).toContain("| New | row |\n| Ada | author |");
});

it("goes in its own cell when the row above it goes", async () => {
  await typeIn("editor", "s");
  elsewhere("| Ada | author |\n", "");
  await userEvent.keyboard("!");
  leaveCell();
  await expect.poll(text).toContain("| - | - |\n| Bọ́lá | editors! |\n\nEnd");
});

it("stays beside what another window types in the same cell", async () => {
  await typeIn("editor", "s");
  elsewhere("editor", "chief editor");
  await userEvent.keyboard("!");
  leaveCell();
  await expect.poll(text).toContain("| chief editors! |");
});

it("stays when one change covers the cells on both sides of it", async () => {
  await typeIn("author", "s");
  elsewhere("Ada | author |\n| Bọ́lá", "Ada L | author |\n| Bola");
  leaveCell();
  await expect.poll(text).toContain("| Ada L | authors |\n| Bola | editor |");
});

it("changes no other cell when its own row goes", async () => {
  await typeIn("author", "s");
  elsewhere("| Ada | author |\n", "");
  await userEvent.keyboard("x");
  leaveCell();
  await new Promise((resume) => setTimeout(resume, 50));
  expect(text()).toContain("| - | - |\n| Bọ́lá | editor |\n\nEnd");
  expect(cells().map((el) => el.textContent)).toEqual(["Name", "Role", "Bọ́lá", "editor"]);
});

it("is in the note when the host saves, and typing goes on in the cell", async () => {
  await typeIn("author", "s");
  editor.flush();
  expect(saved[saved.length - 1]).toContain("| Ada | authors |");
  await userEvent.keyboard("!");
  expect(document.activeElement?.textContent).toBe("authors!");
  leaveCell();
  await expect.poll(text).toContain("| Ada | authors! |");
});

it("is in the note when another document takes its place", async () => {
  await typeIn("author", "s");
  editor.setDocument("Other\n", "b.md");
  expect(saved[saved.length - 1]).toContain("| Ada | authors |");
  await new Promise((resume) => setTimeout(resume, 50));
  expect(text()).toBe("Other\n");
});

it("goes back to how the cell was with undo, after a save too", async () => {
  await typeIn("author", "s");
  editor.flush();
  await userEvent.keyboard("!");
  document.activeElement?.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true }));
  leaveCell();
  await expect.poll(text).toContain("| Ada | author |");
});

it("takes in what another window types in the same cell, and saves it once", async () => {
  await typeIn("author", "s");
  elsewhere("author", "co-author");
  expect(document.activeElement?.textContent).toBe("co-authors");
  editor.flush();
  editor.flush();
  await userEvent.keyboard("!");
  leaveCell();
  await expect.poll(text).toContain("| Ada | co-authors! |");
});

it("stays when the column beside it goes", async () => {
  await typeIn("author", "s");
  elsewhere(TABLE, "| Role |\n| - |\n| author |\n| editor |");
  leaveCell();
  await expect.poll(text).toContain("| Role |\n| - |\n| authors |\n| editor |");
});

it("stays in its table when another is put right above it", async () => {
  await typeIn("author", "s");
  elsewhere("| Name", "| x | y |\n| - | - |\n| 1 | 2 |\n\n| Name");
  leaveCell();
  await expect.poll(text).toContain("| 1 | 2 |\n\n| Name | Role |\n| - | - |\n| Ada | authors |");
});

it("is saved the same however often, with spaces at its ends", async () => {
  await typeIn("author", " ");
  for (let save = 0; save < 3; save++) editor.flush();
  expect(text()).toBe(NOTE);
  await userEvent.keyboard("two");
  for (let save = 0; save < 3; save++) editor.flush();
  expect(text()).toBe(NOTE.replace("author", "author two"));
  expect(saved).toHaveLength(1);
});

it("is not drawn anew by a save, which would break off a half typed letter", async () => {
  await typeIn("author", "s");
  const typedIn = document.activeElement!.firstChild;
  editor.flush();
  expect(document.activeElement!.firstChild).toBe(typedIn);
});

it("leaves no cell open where its table's rows change places", async () => {
  await typeIn("author", "s");
  elsewhere("| Ada | author |\n| Bọ́lá | editor |", "| New | row |\n| Ada | author |");
  expect(editor.view.dom.querySelectorAll("[contenteditable=plaintext-only]").length).toBe(1);
  expect(document.activeElement?.textContent).toBe("authors");
  leaveCell();
  await expect.poll(() => cells().map((el) => el.textContent)).toEqual(["Name", "Role", "New", "row", "Ada", "authors"]);
});

/** Shows `note` in place of the usual one. */
async function openNote(note: string, first: string): Promise<void> {
  editor.setDocument(note, "other.md");
  await expect.poll(() => cells()[0]?.textContent).toBe(first);
}

it("stays in the first cell when it is saved empty in a table with no outer pipes", async () => {
  await openNote("Name | Role\n--- | ---\nAda | author\n", "Name");
  await typeIn("Ada", "{Backspace}{Backspace}{Backspace}");
  editor.flush();
  await userEvent.keyboard("Bo");
  leaveCell();
  await expect.poll(() => cells().map((el) => el.textContent)).toEqual(["Name", "Role", "Bo", "author"]);
  expect(text().startsWith("Name | Role\n")).toBe(true);
});

it("stays in the last cell when it is saved empty in a table with no outer pipes", async () => {
  await openNote("Name | Role\n--- | ---\nAda | me\n", "Name");
  await typeIn("me", "{Backspace}{Backspace}");
  editor.flush();
  await userEvent.keyboard("you");
  leaveCell();
  await expect.poll(() => cells().map((el) => el.textContent)).toEqual(["Name", "Role", "Ada", "you"]);
});

it("stays with a change that covers the cell and changes it", async () => {
  await typeIn("author", "s");
  elsewhere("Ada | author", "Ada L | Author");
  leaveCell();
  await expect.poll(text).toContain("| Ada L | Authors |");
});

it("goes in its own row when another with the same text goes and the table is spaced anew", async () => {
  await openNote("| a | b |\n| - | - |\n| one | no |\n| two | no |\n| three | no |\n", "a");
  const el = cells()[5];
  el.dataset.test = "two";
  expect(el.textContent).toBe("no");
  const { right, top, height } = el.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, button: 0, clientX: right - 1, clientY: top + height / 2 };
  el.dispatchEvent(new MouseEvent("mousedown", at));
  el.dispatchEvent(new MouseEvent("mouseup", at));
  await userEvent.keyboard("t");
  elsewhere(text(), "| a     | b  |\n| ----- | -- |\n| two   | no |\n| three | no |\n");
  leaveCell();
  await expect.poll(() => cells().map((cell) => cell.textContent)).toEqual(["a", "b", "two", "not", "three", "no"]);
});

it("keeps a word whole when another window writes right behind it", async () => {
  await typeIn("author", " wro");
  elsewhere("author", "author (ed)");
  await userEvent.keyboard("te");
  leaveCell();
  await expect.poll(text).toContain("| Ada | author wrote (ed) |");
});

it("is drawn when the caret leaves it, whatever is typed", async () => {
  await openNote("| a |\n| - |\n| *x* |\n", "a");
  await typeIn("x", "{Backspace}{Backspace}{Backspace}_x_");
  leaveCell();
  await expect.poll(text).toContain("| _x_ |");
  await expect.poll(() => cells()[1].textContent).toBe("x");
});

it("is in the note a moment after typing stops, with the caret still in the cell", async () => {
  await typeIn("author", "s");
  await expect.poll(text, { timeout: 2000 }).toContain("| Ada | authors |");
  await userEvent.keyboard("!");
  expect(document.activeElement?.textContent).toBe("authors!");
  leaveCell();
  await expect.poll(text).toContain("| Ada | authors! |");
});

it("does not go in the next row when its own goes and that one changes", async () => {
  await openNote("| a | b |\n| - | - |\n| two | no |\n| three | no |\n", "a");
  await typeIn("two", "X");
  elsewhere("two | no |\n| three | no", "three | yes");
  leaveCell();
  await new Promise((resume) => setTimeout(resume, 50));
  expect(text()).toBe("| a | b |\n| - | - |\n| three | yes |\n");
});

it("types nowhere else once its row is gone", async () => {
  await typeIn("author", "s");
  elsewhere("| Ada | author |\n", "");
  const left = text();
  await userEvent.keyboard("xyz");
  await new Promise((resume) => setTimeout(resume, 50));
  expect(text()).toBe(left);
});

it("goes in its own cell when the columns change places and the rows are sorted", async () => {
  await openNote("| a | b |\n| - | - |\n| zed | no |\n| abe | yes |\n", "a");
  await typeIn("no", "t");
  elsewhere(text(), "| b | a |\n| - | - |\n| yes | abe |\n| no | zed |\n");
  leaveCell();
  await expect.poll(() => cells().map((el) => el.textContent)).toEqual(["b", "a", "yes", "abe", "not", "zed"]);
});

it("goes in its own cell when a column and a row come in at once", async () => {
  await typeIn("author", "s");
  elsewhere(TABLE, "| Id | Name | Role |\n| - | - | - |\n| 1 | Bo | x |\n| 2 | Ada | author |\n| 3 | Bọ́lá | editor |");
  leaveCell();
  await expect.poll(text).toContain("| 2 | Ada | authors |");
});

it("goes in its own cell when a row comes in and the cell beside it changes", async () => {
  await typeIn("author", "s");
  elsewhere("| Ada | author |", "| New | x |\n| Ada L | author |");
  leaveCell();
  await expect.poll(text).toContain("| New | x |\n| Ada L | authors |");
});

/** What every cell says once the edit has ended. */
async function cellsAfterLeaving(): Promise<(string | null)[]> {
  leaveCell();
  await new Promise((resume) => setTimeout(resume, 50));
  return cells().map((el) => el.textContent);
}

it("stays in its row when the cells beside it change places", async () => {
  await openNote("| a | b |\n| - | - |\n| zed | todo |\n| abe | done |\n", "a");
  await typeIn("zed", "X");
  elsewhere(text(), "| a   | b    |\n| --- | ---- |\n| zed | done |\n| abe | todo |\n");
  expect(await cellsAfterLeaving()).toEqual(["a", "b", "zedX", "done", "abe", "todo"]);
});

it("does not go in the table below when its own goes", async () => {
  const table = "| a | b |\n| - | - |\n| one | todo |\n";
  await openNote(`${table}\n${table}`, "a");
  await typeIn("todo", "X");
  editor.view.dispatch({ changes: { from: 0, to: table.length + 1 } });
  expect(await cellsAfterLeaving()).toEqual(["a", "b", "one", "todo"]);
});

it("does not go in the first of two tables when the host puts in a new text", async () => {
  const table = "| a | b |\n| - | - |\n| one | todo |\n";
  const note = `${table}\nmiddle\n\n${table}\nend\n`;
  await openNote(note, "a");
  const second = cells()[7];
  const { right, top, height } = second.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, button: 0, clientX: right - 1, clientY: top + height / 2 };
  second.dispatchEvent(new MouseEvent("mousedown", at));
  second.dispatchEvent(new MouseEvent("mouseup", at));
  await userEvent.keyboard("X");
  editor.setValue(note.replace("end", "END"));
  expect((await cellsAfterLeaving()).slice(0, 4)).toEqual(["a", "b", "one", "todo"]);
});

it("does not go in a row put in right where its own begins", async () => {
  await openNote("| a | b |\n| - | - |\n| two | no |\n", "a");
  await typeIn("two", "X");
  const from = text().indexOf("two");
  editor.view.dispatch({ changes: { from, insert: "one | no |\n| " } });
  const shown = await cellsAfterLeaving();
  expect(shown.slice(0, 4)).toEqual(["a", "b", "one", "no"]);
  expect(shown.slice(4)).toEqual(["twoX", "no"]);
});

it("keeps its pipe when typing stops after a backslash", async () => {
  await openNote("| a | b |\n| - | - |\n| x | y |\n", "a");
  await typeIn("x", ":\\");
  await expect.poll(text, { timeout: 2000 }).toContain("x:\\");
  expect(cells()).toHaveLength(4);
  await userEvent.keyboard("tmp");
  leaveCell();
  await expect.poll(() => cells().map((el) => el.textContent)).toEqual(["a", "b", "x:\\tmp", "y"]);
});

it("is in the note a moment after undo in the cell", async () => {
  await typeIn("author", "s");
  await expect.poll(text, { timeout: 2000 }).toContain("| Ada | authors |");
  document.activeElement?.dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true }));
  await expect.poll(text, { timeout: 2000 }).toContain("| Ada | author |");
});

it("stays in the first title when it is saved empty in a table with no outer pipes", async () => {
  await openNote("Name | Role\n--- | ---\nAda | author\n", "Name");
  await typeIn("Name", "{Backspace}{Backspace}{Backspace}{Backspace}");
  editor.flush();
  await userEvent.keyboard("Who");
  leaveCell();
  await expect.poll(() => cells().map((el) => el.textContent)).toEqual(["Who", "Role", "Ada", "author"]);
});

it("is not in the note while an input method is still at a letter", async () => {
  await typeIn("author", "s");
  const el = document.activeElement!;
  el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  await userEvent.keyboard("ni");
  await new Promise((resume) => setTimeout(resume, 700));
  expect(text()).toBe(NOTE);
  el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "ni" }));
  await expect.poll(text, { timeout: 2000 }).toContain("| Ada | authorsni |");
});

/** Types at the end of the cell with this number, for texts that repeat. */
async function typeInCell(index: number, typed: string): Promise<void> {
  const { right, top, height } = cells()[index].getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, button: 0, clientX: right - 1, clientY: top + height / 2 };
  cells()[index].dispatchEvent(new MouseEvent("mousedown", at));
  cells()[index].dispatchEvent(new MouseEvent("mouseup", at));
  await userEvent.keyboard(typed);
}

it("is one line of the note, whatever line breaks are typed", async () => {
  await typeIn("author", "{Shift>}{Enter}{/Shift}more");
  document.execCommand("insertText", false, "x\ny");
  for (const letter of "AB") {
    editor.flush();
    await userEvent.keyboard(letter);
  }
  leaveCell();
  await expect.poll(text).toContain("AB |\n| Bọ́lá");
  expect(text().split("\n")).toHaveLength(NOTE.split("\n").length);
  expect(cells()).toHaveLength(6);
});

it.each([
  ["todo", "| amy | todo |\n| amy | todo |"],
  ["zed", "| amy | todo |\n| amy | todo |"],
  ["todo", "| amy | todo |"],
  ["zed", "| amy | todo |"],
  ["todo", "| bob | todo |\n| cat | wait |\n| dan | wait |"],
])("does not go from %s in a row that only shares a word: %s", async (typedIn, rows) => {
  const head = "| a | b |\n| - | - |\n";
  await openNote(`${head}| zed | todo |\n| amy | done |\n`, "a");
  await typeIn(typedIn, "X");
  elsewhere("| zed | todo |\n| amy | done |", rows);
  leaveCell();
  await new Promise((resume) => setTimeout(resume, 50));
  expect(text()).toBe(`${head}${rows}\n`);
});

it("goes on in a new empty row when another row is added below it", async () => {
  await openNote("| a | b |\n| - | - |\n| one | two |\n|  |  |\n", "a");
  await typeInCell(4, "X");
  editor.view.dispatch({ changes: { from: text().length - 1, insert: "\n|  |  |" } });
  expect(await cellsAfterLeaving()).toEqual(["a", "b", "one", "two", "X", "", "", ""]);
});

it("goes on in the second of two equal rows when a row is added between them", async () => {
  await openNote("| a | b |\n| - | - |\n| call | no |\n| call | no |\n", "a");
  await typeInCell(5, "t");
  const between = text().indexOf("no |") + 4;
  editor.view.dispatch({ changes: { from: between, insert: "\n| new | x |" } });
  expect(await cellsAfterLeaving()).toEqual(["a", "b", "call", "no", "new", "x", "call", "not"]);
});

it("goes on when the host puts in a text that differs below", async () => {
  const table = "| a | b |\n| - | - |\n| one | todo |\n";
  const note = `${table}\nmiddle\n\n${table}\nend\n`;
  await openNote(note, "a");
  await typeInCell(3, "X");
  editor.setValue(note.replace("end", "END"));
  expect((await cellsAfterLeaving()).slice(0, 4)).toEqual(["a", "b", "one", "todoX"]);
});

it("is in the note when the table was drawn anew while an input method was at a letter", async () => {
  await typeIn("author", "s");
  document.activeElement!.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  elsewhere("| Bọ́lá | editor |", "| Bọ́lá | editor |\n| New | row |");
  await userEvent.keyboard("!");
  await expect.poll(text, { timeout: 2000 }).toContain("| Ada | authors! |");
});

it("does not open in a note that is only to be read", async () => {
  editor.view.dispatch({ effects: StateEffect.appendConfig.of(EditorState.readOnly.of(true)) });
  await typeIn("author", "s");
  leaveCell();
  await new Promise((resume) => setTimeout(resume, 700));
  expect(text()).toBe(NOTE);
});

it("goes on in its row when the host sorts the rows", async () => {
  const rows = ["| Zed | no |", "| Kim | yes |", "| Lee | yes |", "| Ada | no |"];
  const note = (sorted: string[]): string => `| Who | Done |\n| - | - |\n${sorted.join("\n")}\n\nEnd\n`;
  editor.setValue(note(rows));
  await expect.poll(() => cells().length).toBe(10);
  await typeIn("Zed", "my");
  editor.flush();
  editor.setValue(note([rows[3], rows[1], rows[2], "| Zedmy | no |"]));
  await userEvent.keyboard("!");
  leaveCell();
  await expect.poll(text).toBe(note([rows[3], rows[1], rows[2], "| Zedmy! | no |"]));
});
