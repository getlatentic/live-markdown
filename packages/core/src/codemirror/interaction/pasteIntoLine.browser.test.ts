/**
 * @browser: a heading copied in the editor and pasted beside another heading's
 * text, in WebKit with the real editor surface. The copy carries the markdown
 * source (`# Title`) as plain text, and the HTML that marks it as the editor's
 * own, so the paste takes the plain-text path. Events are synthetic but carry
 * real DataTransfer objects: the system pasteboard is out of reach here.
 */

import { afterEach, describe, expect, it } from "vitest";
import type { EditorView } from "@codemirror/view";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";

let editor: MarkdownEditor<string> | null = null;
let parent: HTMLDivElement | null = null;

afterEach(() => {
  editor?.destroy();
  parent?.remove();
  editor = null;
  parent = null;
});

function mount(value: string): EditorView {
  parent = document.body.appendChild(document.createElement("div"));
  parent.style.width = "600px";
  editor = createMarkdownEditor<string>(parent, {
    value,
    onChange: () => {},
    renderClipboardHtml: (markdown) => `<p>${markdown}</p>`,
  });
  editor.view.focus();
  return editor.view;
}

function copy(view: EditorView, from: number, to: number): DataTransfer {
  view.dispatch({ selection: { anchor: from, head: to } });
  const clipboardData = new DataTransfer();
  view.contentDOM.dispatchEvent(new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true }));
  return clipboardData;
}

function paste(view: EditorView, at: number, clipboardData: DataTransfer): void {
  view.dispatch({ selection: { anchor: at } });
  view.contentDOM.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
}

const DOC = "# Title\n\n## Heading\n\nBody";
const HEADING = DOC.indexOf("Heading");

describe("a heading copied in the editor", () => {
  it.each([
    ["start", HEADING, "## TitleHeading"],
    ["middle", HEADING + 3, "## HeaTitleding"],
    ["end", HEADING + "Heading".length, "## HeadingTitle"],
  ])("pasted at the %s of another heading joins its text", (_where, at, heading) => {
    const view = mount(DOC);
    const copied = copy(view, 0, "# Title".length);
    expect(copied.getData("text/plain")).toBe("# Title");
    paste(view, at, copied);
    expect(view.state.doc.toString()).toBe(`# Title\n\n${heading}\n\nBody`);
  });

  it("from a web page, pasted at a heading's end, joins its text", () => {
    const view = mount(DOC);
    const copied = new DataTransfer();
    copied.setData("text/plain", "Other");
    copied.setData("text/html", "<meta charset='utf-8'><h1>Other</h1>");
    paste(view, HEADING + "Heading".length, copied);
    expect(view.state.doc.toString()).toBe("# Title\n\n## HeadingOther\n\nBody");
  });
});
