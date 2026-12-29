/** @browser: two whole editors that show one text, typed in by turns. */

import { EditorSelection } from "@codemirror/state";
import { userEvent } from "@vitest/browser/context";
import { afterEach, expect, it } from "vitest";

import { modChord } from "../codemirror/core/testKeys";
import { createMarkdownEditor, type MarkdownEditor } from "../createMarkdownEditor";
import { NoteForTests } from "./noteForTests";
import { SharedDocument } from "./sharedDocument";

const TABLE = "| Name | Role |\n| - | - |\n| Ada | author |\n| Bọ́lá | editor |";
const NOTE = `# Ìwé\n\nFirst line.\n\n${TABLE}\n\n- one\n- two\n\nLast line.\n`;

interface Window {
  editor: MarkdownEditor;
  doc: SharedDocument;
  parent: HTMLElement;
}

let windows: Window[] = [];
let isLive = false;

/** Two windows on `note`, with messages delivered as they come. */
async function open(note: NoteForTests, count = 2): Promise<Window[]> {
  windows = Array.from({ length: count }, () => {
    const parent = document.body.appendChild(document.createElement("div"));
    Object.assign(parent.style, { width: "480px", height: "360px", overflow: "auto", display: "inline-block" });
    const doc = new SharedDocument(note.attach());
    return { parent, doc, editor: createMarkdownEditor(parent, { value: "", shared: doc, filePath: "a.md", onChange: () => { throw new Error("a shared document has no onChange"); } }) };
  });
  isLive = true;
  void deliver(note);
  await expect.poll(() => windows.every(({ editor }) => !note.body.toString().includes("| - |") || editor.view.dom.querySelector("[data-row]"))).toBeTruthy();
  return windows;
}

async function deliver(note: NoteForTests): Promise<void> {
  while (isLive) {
    note.waiting.shift()?.();
    await new Promise((resume) => setTimeout(resume, note.waiting.length > 0 ? 0 : 2));
  }
}

afterEach(() => {
  isLive = false;
  for (const { editor, doc, parent } of windows) {
    editor.destroy();
    doc.close();
    parent.remove();
  }
});

const text = ({ editor }: Window): string => editor.view.state.doc.toString();

function caret({ editor: { view } }: Window, after: string): void {
  view.focus();
  view.dispatch({ selection: EditorSelection.cursor(view.state.doc.toString().indexOf(after) + after.length) });
}

/** Everyone has `expected`. */
async function agree(note: NoteForTests, expected: string): Promise<void> {
  await expect.poll(() => [note.body.toString(), ...windows.map(text)]).toEqual(Array(windows.length + 1).fill(expected));
}

const cell = ({ editor }: Window, content: string): HTMLElement =>
  [...editor.view.dom.querySelectorAll<HTMLElement>("[data-row][data-col]")].find((el) => el.textContent === content)!;

function click(el: HTMLElement): void {
  const { right, top, height } = el.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, button: 0, clientX: right - 1, clientY: top + height / 2 };
  el.dispatchEvent(new MouseEvent("mousedown", at));
  el.dispatchEvent(new MouseEvent("mouseup", at));
}

it("shows typing at once in the other, whose caret stays with its text", async () => {
  const note = new NoteForTests(NOTE);
  const [a, b] = await open(note);
  caret(b, "Last line.");
  caret(a, "First line.");
  await userEvent.keyboard(" Ẹ káàárọ̀{Enter}more");
  await agree(note, NOTE.replace("First line.", "First line. Ẹ káàárọ̀\nmore"));
  caret(a, "more");
  const { main } = b.editor.view.state.selection;
  expect(b.editor.view.state.sliceDoc(main.head - 10, main.head)).toBe("Last line.");
});

it("undoes only what was typed in its own window", async () => {
  const note = new NoteForTests(NOTE);
  const [a, b] = await open(note);
  caret(a, "First line.");
  await userEvent.keyboard(" mine");
  await agree(note, NOTE.replace("First line.", "First line. mine"));
  caret(b, "Last line.");
  await userEvent.keyboard(" yours");
  await agree(note, NOTE.replace("First line.", "First line. mine").replace("Last line.", "Last line. yours"));
  a.editor.view.focus();
  await userEvent.keyboard(modChord("z"));
  await agree(note, NOTE.replace("Last line.", "Last line. yours"));
  await userEvent.keyboard(modChord("z"));
  await agree(note, NOTE.replace("Last line.", "Last line. yours"));
});

it("runs no typing rule on what comes from the other", async () => {
  const note = new NoteForTests(NOTE);
  const [a] = await open(note);
  caret(a, "- two");
  await userEvent.keyboard("{Enter}three{Enter}{Tab}four");
  await agree(note, NOTE.replace("- two", "- two\n- three\n  - four"));
});

it("keeps what both type in one table", async () => {
  const note = new NoteForTests(NOTE);
  const [a, b] = await open(note);
  click(cell(a, "author"));
  await userEvent.keyboard("s");
  // The other window writes in the table while the cell is open.
  b.editor.view.dispatch({ changes: { from: NOTE.indexOf("| Ada"), insert: "| New | row |\n" }, userEvent: "input.table.structure" });
  await expect.poll(() => text(a)).toContain("| New | row |");
  await userEvent.keyboard("!");
  click(cell(b, "editor"));
  await userEvent.keyboard("s");
  b.editor.flush();
  await agree(note, NOTE.replace("| Ada | author |", "| New | row |\n| Ada | authors! |").replace("editor", "editors"));
});

it("takes the text of an open cell along to another editor", async () => {
  const note = new NoteForTests(NOTE);
  const [a, b] = await open(note);
  click(cell(a, "author"));
  await userEvent.keyboard("s");
  b.editor.showShared(a.doc, "a.md");
  a.editor.setDocument("Another\n", "b.md");
  await expect.poll(() => note.body.toString()).toBe(NOTE.replace("author", "authors"));
  expect(text(b)).toBe(note.body.toString());
});

it("does not break off an accent that is half typed", async () => {
  const note = new NoteForTests(NOTE);
  const [a, b] = await open(note);
  caret(a, "First line.");
  const { contentDOM } = a.editor.view;
  contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  const at = text(b).indexOf("First");
  b.editor.view.dispatch({ changes: { from: at, insert: "The " }, userEvent: "input.type" });
  await expect.poll(() => note.body.toString()).toContain("The First line.");
  await new Promise((resume) => setTimeout(resume, 100));
  expect(text(a)).not.toContain("The First");
  document.execCommand("insertText", false, "ẹ́");
  contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "ẹ́" }));
  await agree(note, NOTE.replace("First line.", "The First line.ẹ́"));
});

it("keeps the caret and undo through a change of mode and of document", async () => {
  const note = new NoteForTests(NOTE);
  const [a, b] = await open(note);
  caret(a, "First line.");
  await userEvent.keyboard(" typed");
  a.editor.setMode("source");
  await expect.poll(() => a.editor.view.dom.textContent).toContain("| - | - |");
  a.editor.setDocument("Another\n", "b.md");
  caret(b, "Last line.");
  await userEvent.keyboard(" meanwhile");
  const other = NOTE.replace("Last line.", "Last line. meanwhile");
  await expect.poll(() => a.doc.body).toBe(other.replace("First line.", "First line. typed"));
  a.editor.showShared(a.doc, "a.md");
  a.editor.setMode("wysiwyg");
  await expect.poll(() => a.editor.view.dom.textContent).not.toContain("| - | - |");
  await agree(note, other.replace("First line.", "First line. typed"));
  const { main } = a.editor.view.state.selection;
  expect(a.editor.view.state.sliceDoc(main.head - 6, main.head)).toBe(" typed");
  a.editor.view.focus();
  await userEvent.keyboard(modChord("z"));
  await agree(note, other);
});

it("has the front matter in the file, and never in the text", async () => {
  const head = "---\ntitle: Ìwé\n---\n\n";
  const note = new NoteForTests("Body\n", head);
  const [a, b] = await open(note);
  expect([text(a), a.editor.getValue()]).toEqual(["Body\n", `${head}Body\n`]);
  note.setHead("---\ntitle: New\n---\n\n");
  caret(b, "Body");
  await userEvent.keyboard("!");
  await expect.poll(() => a.editor.getValue()).toBe("---\ntitle: New\n---\n\nBody!\n");
});

const PARAGRAPH = "A paragraph long enough to need more than one line in a window as narrow as this one is.";

it.each([
  ["short lines", "New\n\n".repeat(20)],
  ["long lines", `${PARAGRAPH} ${PARAGRAPH}\n\n`.repeat(40)],
  ["a table", `${TABLE}\n\n`],
])("holds the lines on screen still when %s come in above them", async (_name, added) => {
  const note = new NoteForTests(Array.from({ length: 200 }, (_, n) => `${n} ${PARAGRAPH}`).join("\n\n"));
  const [a, b] = await open(note);
  const { view } = a.editor;
  b.editor.view.focus();
  a.parent.scrollTop = 4000;
  const settled = () => new Promise((resume) => setTimeout(resume, 200));
  await settled();
  const lines = () => [...view.dom.querySelectorAll<HTMLElement>(".cm-line")];
  const { top } = a.parent.getBoundingClientRect();
  const seen = lines().find((line) => line.textContent && line.getBoundingClientRect().top > top + 20)!;
  const [before, words] = [seen.getBoundingClientRect().top, seen.textContent];
  b.editor.view.dispatch({ changes: { from: 0, insert: added } });
  await expect.poll(() => text(a).startsWith(added)).toBe(true);
  await settled();
  const now = lines().find((line) => line.textContent === words);
  expect(Math.abs((now?.getBoundingClientRect().top ?? Infinity) - before)).toBeLessThan(2);
});

it("keeps the caret and the focus when the shared copy of what is on screen comes", async () => {
  const note = new NoteForTests(NOTE);
  const parent = document.body.appendChild(document.createElement("div"));
  const editor = createMarkdownEditor(parent, { value: NOTE, filePath: "a.md", onChange: () => {} });
  const doc = new SharedDocument(note.attach());
  windows = [{ editor, doc, parent }];
  isLive = true;
  void deliver(note);
  caret(windows[0], "First");
  editor.showShared(doc, "a.md");
  await userEvent.keyboard(" typed");
  await expect.poll(() => note.body.toString()).toContain("First typed line.");
});
