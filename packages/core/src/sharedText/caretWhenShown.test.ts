// @vitest-environment jsdom
/** The caret when a shared document takes the place of the host's own text. */

import { afterEach, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../createMarkdownEditor";
import { NoteForTests } from "./noteForTests";
import { SharedDocument } from "./sharedDocument";

let editor: MarkdownEditor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

const showing = (value: string): MarkdownEditor =>
  (editor = createMarkdownEditor(document.createElement("div"), { value, filePath: "a.md", onChange: () => {} }));

const caret = ({ view }: MarkdownEditor): number => view.state.selection.main.head;

it.each([
  ["at the same letter when lines came in above", "Hello", 5, "Title\nHello", 11],
  ["at the same letter when lines went above", "Title\nHello", 11, "Hello", 5],
  ["beside a character of two halves, not in it", "ab", 1, "😀b", 2],
  ["where it was in the same text", "one two", 3, "one two", 3],
])("is %s", (_, before, at, shared, now) => {
  const shown = showing(before);
  shown.view.dispatch({ selection: { anchor: at } });
  shown.showShared(new SharedDocument(new NoteForTests(shared).attach()), "a.md");
  expect(caret(shown)).toBe(now);
});

it("is where the shared document had it, when that was shown before", () => {
  const doc = new SharedDocument(new NoteForTests("Hello again").attach());
  const shown = showing("Hello again");
  shown.showShared(doc, "a.md");
  shown.view.dispatch({ selection: { anchor: 8 } });
  shown.setDocument("Other", "b.md");
  shown.setDocument("Hello again", "a.md");
  shown.showShared(doc, "a.md");
  expect(caret(shown)).toBe(8);
});
