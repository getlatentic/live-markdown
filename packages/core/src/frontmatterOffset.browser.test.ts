/**
 * @browser: a note with front matter starts its first line where a note
 * without it does, so switching between them does not move the title.
 */

import { afterEach, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "./createMarkdownEditor";

let editor: MarkdownEditor<string> | null = null;
let parent: HTMLDivElement | null = null;

afterEach(() => {
  editor?.destroy();
  parent?.remove();
  editor = null;
  parent = null;
});

function titleOffset(value: string): number {
  parent = document.createElement("div");
  parent.style.width = "600px";
  document.body.appendChild(parent);
  editor = createMarkdownEditor<string>(parent, { value, onChange: () => {} });
  const title = [...editor.view.contentDOM.querySelectorAll(".cm-line")].find((line) => line.textContent?.includes("Title"))!;
  const offset = title.getBoundingClientRect().top - editor.view.contentDOM.getBoundingClientRect().top;
  editor.destroy();
  parent.remove();
  editor = null;
  parent = null;
  return offset;
}

it("puts the title of a note with front matter where a plain note has it", () => {
  const plain = titleOffset("# Title\n\nText");
  const withFrontMatter = titleOffset("---\nstatus: draft\n---\n\n# Title\n\nText");
  expect(withFrontMatter).toBe(plain);
});

it("starts the first line at the title, not a blank line", () => {
  parent = document.createElement("div");
  document.body.appendChild(parent);
  editor = createMarkdownEditor<string>(parent, { value: "---\nstatus: draft\n---\n\n# Title", onChange: () => {} });
  expect(editor.view.contentDOM.querySelector(".cm-line")!.textContent).toContain("Title");
});
