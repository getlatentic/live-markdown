/**
 * Keys and commands while cells are selected by a drag, in WebKit. The caret
 * is still in the text, out of sight, and nothing may happen there.
 */

import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { userEvent } from "@vitest/browser/context";
import { afterEach, describe, expect, it, vi } from "vitest";

import { editorBaseTheme } from "../core/editorTheme";
import { modChord } from "../core/testKeys";
import { editingStack } from "../editingStack";
import { editorDialect } from "../editorDialect";
import { blockCommands, formatCommands } from "../format";
import { type CellRef, cellElement } from "./cellEditingSurface";
import { InlineCellSurface } from "./inlineCellSurface";
import { tableV2 } from "./tableV2";
import { tableV2Interaction } from "./tableV2Interaction";
import { SELECTED_CLASS } from "./tableV2Selection";

const TABLE = "| a | b |\n| - | - |\n| 1 | 2 |";
const note = (table: string) => `intro prose\n\n${table}\n\noutro`;

let view: EditorView | null = null;
let surface: InlineCellSurface | null = null;

/** A note with the cells from `from` to `to` dragged over and the caret in `intro`. */
async function dragged(from: CellRef, to: CellRef, table = TABLE): Promise<EditorView> {
  surface = new InlineCellSurface();
  const v = (view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: note(table),
      selection: EditorSelection.cursor(5),
      extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), editingStack, editorBaseTheme, tableV2(surface), tableV2Interaction(surface)],
    }),
  }));
  v.focus();
  const cell = (ref: CellRef) => cellElement(v, note(table).indexOf(table), ref)!;
  await vi.waitFor(() => expect(cell(from)).not.toBeNull());
  mouse("mousedown", cell(from));
  mouse("mousemove", cell(to));
  mouse("mouseup", cell(to));
  return v;
}

function mouse(type: string, el: Element): void {
  const { left, top } = el.getBoundingClientRect();
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: left + 5, clientY: top + 5 }));
}

const all = () => dragged({ row: 0, col: 0 }, { row: 1, col: 1 });
const selected = () => document.querySelectorAll(`.${SELECTED_CLASS}`).length;
const doc = () => {
  surface!.commit(view!);
  return view!.state.doc.toString();
};

afterEach(() => {
  surface?.cancel();
  view?.destroy();
});

describe("cells selected by a drag", () => {
  it("get bold, italic and code, each on its own, and lose them again", async () => {
    const v = await all();
    for (const [toggle, sign] of [[formatCommands.toggleBold, "**"], [formatCommands.toggleItalic, "*"], [formatCommands.toggleInlineCode, "`"]] as const) {
      toggle(v);
      expect(doc()).toBe(note(`| ${sign}a${sign} | ${sign}b${sign} |\n| - | - |\n| ${sign}1${sign} | ${sign}2${sign} |`));
      expect(selected()).toBe(4);
      toggle(v);
      expect(doc()).toBe(note(TABLE));
    }
    expect(v.state.selection.main.head).toBe(5);
  });

  it("get bold in the selected column alone", async () => {
    const v = await dragged({ row: 0, col: 1 }, { row: 1, col: 1 });
    formatCommands.toggleBold(v);
    expect(doc()).toBe(note("| a | **b** |\n| - | - |\n| 1 | **2** |"));
  });

  it("get bold from the key", async () => {
    await all();
    await userEvent.keyboard(modChord("b"));
    expect(doc()).toBe(note("| **a** | **b** |\n| - | - |\n| **1** | **2** |"));
  });

  it("keep the keyboard when a button gives the editor the focus", async () => {
    const v = await all();
    formatCommands.toggleBold(v);
    v.focus();
    await vi.waitFor(() => expect(document.activeElement).not.toBe(v.contentDOM));
    await userEvent.keyboard("{Backspace}");
    expect(doc()).toBe(note("|  |  |\n| - | - |\n|  |  |"));
  });

  it.each(["{Backspace}", "{Delete}"])("are emptied by %s and stay selected", async (key) => {
    const v = await all();
    await userEvent.keyboard(key);
    expect(doc()).toBe(note("|  |  |\n| - | - |\n|  |  |"));
    expect(selected()).toBe(4);
    expect(v.state.selection.main.head).toBe(5);
  });

  it("keep their height when they are emptied", async () => {
    await all();
    const heights = () => [...document.querySelectorAll("tr")].map((row) => Math.round(row.getBoundingClientRect().height));
    const before = heights();
    await userEvent.keyboard("{Backspace}");
    expect(selected()).toBe(4);
    expect(heights()).toEqual(before);
  });

  it("stay as they are where emptying them would change the table", async () => {
    const table = "a | b\n--- | ---\n1 | 2";
    await dragged({ row: 0, col: 0 }, { row: 1, col: 0 }, table);
    await userEvent.keyboard("{Backspace}");
    expect(doc()).toBe(note(table));
  });

  it("are copied and emptied by a cut", async () => {
    await all();
    let copied = "";
    const onCopy = (event: ClipboardEvent) => void (copied = event.clipboardData!.getData("text/plain"));
    document.addEventListener("copy", onCopy);
    await userEvent.keyboard(modChord("x"));
    document.removeEventListener("copy", onCopy);
    expect(copied).toBe("a\tb\n1\t2");
    expect(doc()).toBe(note("|  |  |\n| - | - |\n|  |  |"));
  });

  it("give what is typed to the first of them", async () => {
    await all();
    await userEvent.keyboard("xy");
    expect(doc()).toBe(note("| xy | b |\n| - | - |\n| 1 | 2 |"));
  });

  it.each(["{Enter}", "{Tab}", "{ArrowRight}", "{ArrowDown}"])("give the caret to the first of them on %s", async (key) => {
    await all();
    await userEvent.keyboard(`${key}x`);
    expect(doc()).toBe(note("| ax | b |\n| - | - |\n| 1 | 2 |"));
  });

  it("are let go by Escape, and the caret is back in the text", async () => {
    await all();
    await userEvent.keyboard("{Escape}");
    expect(selected()).toBe(0);
    await userEvent.keyboard("x");
    expect(doc()).toBe(note(TABLE).replace("intro", "introx"));
  });

  it("leave the text alone when a block command is run", async () => {
    const v = await all();
    for (const command of Object.values(blockCommands)) {
      command(v);
      expect(doc()).toBe(note(TABLE));
    }
  });

  it("do not take a copy made elsewhere", async () => {
    await all();
    const field = document.body.appendChild(document.createElement("textarea"));
    field.focus();
    const event = new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    field.remove();
    expect(event.defaultPrevented).toBe(false);
  });
});
