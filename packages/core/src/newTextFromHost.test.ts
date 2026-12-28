// @vitest-environment jsdom
import fc from "fast-check";
import { afterEach, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "./createMarkdownEditor";

let editor: MarkdownEditor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

const file = fc
  .array(fc.tuple(fc.constantFrom("", "one", "two", "Bọ́lá", "| a | b |"), fc.constantFrom("\n", "\r\n", "\r")), { maxLength: 6 })
  .map((lines) => lines.flat().join(""));
const oneKind = fc.tuple(file, fc.constantFrom("\n", "\r\n")).map(([text, lineBreak]) => text.replace(/\r\n?|\n/g, lineBreak));
const head = fc.constantFrom("", "---\nt: 1\n---\n", "---\r\nt: 2\r\n---\r\n");
const text = fc.tuple(head, fc.oneof(file, oneKind)).map((parts) => parts.join(""));

it("shows a new text from the host exactly, whatever its line endings", () => {
  fc.assert(
    fc.property(text, text, (before, after) => {
      editor?.destroy();
      editor = createMarkdownEditor(document.createElement("div"), { value: before, filePath: "a.md", onChange: () => {} });
      editor.setDocument(after, "a.md");
      expect(editor.getValue()).toBe(after);
    }),
    { numRuns: 500, examples: [["a\r\nb\r\n", "a\r\nb\r\nc\r\n"], ["a\nb\nc", "a\r\nb\r\nc"]] },
  );
});
