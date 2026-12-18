/**
 * @browser: a title selected back to its start — Shift-⌘-← pressed again at
 * the title's first letter, or a triple click — starts the selection in front
 * of the hidden `# `. Deleting or typing over it keeps the line a heading.
 */

import { userEvent } from "@vitest/browser/context";
import { afterEach, describe, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";

let editor: MarkdownEditor<string> | null = null;
let parent: HTMLDivElement | null = null;

afterEach(() => {
  editor?.destroy();
  parent?.remove();
  editor = null;
  parent = null;
});

const mac = /Mac/.test(navigator.platform);
const SELECT_TO_LINE_START = mac ? "{Shift>}{Meta>}{ArrowLeft}{/Meta}{/Shift}" : "{Shift>}{Home}{/Shift}";

/** Shift-⌘-← to the title's first letter, then again: the second press
 *  crosses the hidden marker to the start of the line. */
async function selectToLineStart(): Promise<void> {
  await userEvent.keyboard(SELECT_TO_LINE_START);
  await userEvent.keyboard(SELECT_TO_LINE_START);
}

function mount(value: string, caret: number) {
  parent = document.body.appendChild(document.createElement("div"));
  parent.style.width = "600px";
  editor = createMarkdownEditor<string>(parent, { value, onChange: () => {} });
  editor.view.focus();
  editor.view.dispatch({ selection: { anchor: caret } });
  return editor.view;
}

describe("a title selected back to the start of its line", () => {
  it("Delete removes the selected word and the line stays a heading", async () => {
    const doc = "# Untitled Research Proposal";
    const view = mount(doc, "# Untitled".length);
    await selectToLineStart();
    expect(view.state.selection.main.from).toBe(0);
    await userEvent.keyboard("{Delete}");
    expect(view.state.doc.toString()).toBe("#  Research Proposal");
  });

  it("typing replaces the title and the line stays a heading", async () => {
    const doc = "# Untitled\n\nBody";
    const view = mount(doc, "# Untitled".length);
    await selectToLineStart();
    expect(view.state.selection.main.from).toBe(0);
    await userEvent.keyboard("Plan");
    expect(view.state.doc.toString()).toBe("# Plan\n\nBody");
  });

  it("typing over a triple-clicked title keeps the heading", async () => {
    const view = mount("# Untitled", 0);
    await userEvent.tripleClick(view.contentDOM.querySelector(".cm-line")!);
    expect(view.state.selection.main.from).toBe(0);
    await userEvent.keyboard("Plan");
    expect(view.state.doc.toString()).toBe("# Plan");
  });
});

const SELECT_WORD_BACK = mac ? "{Shift>}{Alt>}{ArrowLeft}{/Alt}{/Shift}" : "{Shift>}{Control>}{ArrowLeft}{/Control}{/Shift}";

describe("part of a title selected past its start", () => {
  it.each(["{Backspace}", "{Delete}"])("word by word, then %s, keeps the heading", async (key) => {
    const view = mount("# Untitled Research", "# Unti".length);
    await userEvent.keyboard(SELECT_WORD_BACK);
    await userEvent.keyboard(SELECT_WORD_BACK);
    expect(view.state.selection.main.from).toBe(0);
    await userEvent.keyboard(key);
    expect(view.state.doc.toString()).toBe("# tled Research");
  });

  it.each(["{Backspace}", "{Delete}"])("up from the line below, then %s, keeps the heading", async (key) => {
    const view = mount("# Untitled Research\n\nBody line", "# Untitled Research\n\nBody".length);
    await userEvent.keyboard("{Shift>}{ArrowUp}{ArrowUp}{ArrowUp}{/Shift}");
    expect(view.state.selection.main.from).toBe(0);
    await userEvent.keyboard(key);
    expect(view.state.doc.toString()).toBe("#  line");
  });
});
