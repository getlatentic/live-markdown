/**
 * @browser: text from an input method over a selection and beside a table.
 * The browser puts it in the page itself, so jsdom cannot show where it goes.
 */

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

const painted = () => new Promise((resolve) => setTimeout(resolve, 100));

/** `text` composed over the selection `from`–`to`, as two keys make an é. */
async function composed(doc: string, from: number, to: number, text: string): Promise<string> {
  parent = document.body.appendChild(document.createElement("div"));
  parent.style.width = "600px";
  editor = createMarkdownEditor<string>(parent, { value: doc, onChange: () => {} });
  const { view } = editor;
  await painted();
  view.focus();
  view.dispatch({ selection: { anchor: from, head: to } });
  await painted();
  view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
  document.execCommand("insertText", false, text);
  view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: text }));
  await painted();
  return view.state.doc.toString();
}

describe("text from an input method", () => {
  it.each([
    ["at a caret", "a b", 1, 1, "aé b"],
    ["over a word", "one two", 4, 7, "one é"],
    ["over a selection that starts in bold", "**a b** c", 4, 9, "**a é**"],
    ["over two items", "- one\n- two", 2, 11, "- é"],
    ["over a whole heading", "# a\n# b", 0, 4, "# é\n# b"],
  ])("%s goes where a typed letter goes", async (_name, doc, from, to, expected) => {
    expect(await composed(doc, from, to, "é")).toBe(expected);
  });

  it("that never comes leaves the note as it was", async () => {
    const note = "- a\n\n  b";
    expect(await composed(note, 2, 3, "")).toBe(note);
  });
});
