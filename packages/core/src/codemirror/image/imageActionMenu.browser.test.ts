import { afterEach, describe, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";
import { showImageActionMenu } from "./imageActionMenu";

let editor: MarkdownEditor<string> | null = null;
let parent: HTMLDivElement | null = null;

afterEach(() => {
  document.querySelectorAll(".cm-image-menu").forEach((menu) => menu.remove());
  editor?.destroy();
  parent?.remove();
});

describe("@browser the image menu", () => {
  it("is drawn with the editor's styles, not as bare buttons", () => {
    parent = document.body.appendChild(document.createElement("div"));
    editor = createMarkdownEditor<string>(parent, { value: "![alt](images/x.png)", onChange: () => {} });
    showImageActionMenu({ x: 0, y: 0, view: editor.view, alt: "alt", rawSrc: "images/x.png", sourceFrom: 0, sourceTo: 20 });
    const item = document.querySelector<HTMLElement>(".cm-image-menu__item")!;

    expect(getComputedStyle(item).borderTopStyle).toBe("none");
    expect(getComputedStyle(item).textAlign).toBe("start");
  });
});
