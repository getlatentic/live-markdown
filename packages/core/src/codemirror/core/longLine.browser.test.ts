/**
 * A very long line is drawn in part, with a placeholder as tall as the rest.
 * Without the placeholder the line measures too short, and CodeMirror draws
 * all of it, measures again and starts over: seconds with nothing answering.
 */

import { EditorView } from "@codemirror/view";
import { afterEach, expect, it, vi } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";

const PIECE = "Some *words* with **bold** and `code` and a [link](https://example.com) in[^1] one line, ";
const PIECES = 450;

let editor: MarkdownEditor | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  editor?.destroy();
  host?.remove();
});

const placeholders = (view: EditorView): HTMLElement[] =>
  [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-line div[contenteditable=false]")].filter((el) => parseFloat(el.style.height) > 100);

// The drawn part ends at a place that depends on the width, so the text is
// moved along to put each part of a piece there.
it.each(Array.from({ length: 11 }, (_, i) => i * 8))("the rest of a long line keeps its height, text moved by %i", async (moved) => {
  host = document.body.appendChild(document.createElement("div"));
  host.style.cssText = "width:760px;height:600px";
  editor = createMarkdownEditor(host, { value: "short", filePath: "a.md", onChange: () => {} });
  editor.view.dom.style.height = "600px";
  editor.setDocument(`${"x".repeat(moved)}${PIECE.repeat(PIECES)}`, "b.md");
  const { view } = editor;
  await vi.waitFor(() => expect(view.contentDOM.querySelectorAll(".cm-line *").length).toBeGreaterThan(100));
  for (let frame = 0; frame < 6; frame++) await new Promise((resume) => requestAnimationFrame(resume));
  expect(placeholders(view)).toHaveLength(1);
  expect(view.contentDOM.querySelectorAll(".cm-line *").length).toBeLessThan(PIECES * 20);
});
