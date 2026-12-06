// @vitest-environment jsdom
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor, makeFullEditor, text } from "../core/editorTestHarness";
import { TaskCheckboxWidget } from "./taskCheckboxWidget";

describe("TaskCheckboxWidget", () => {
  afterEach(destroyEditors);

  it("renders a checkbox reflecting the checked state", () => {
    const view = makeEditor("- [ ] task", 0);
    const dom = new TaskCheckboxWidget(false).toDOM(view) as HTMLInputElement;
    expect(dom.tagName).toBe("INPUT");
    expect(dom.type).toBe("checkbox");
    expect(dom.checked).toBe(false);
    expect(new TaskCheckboxWidget(true).toDOM(view).getAttribute("type")).toBe("checkbox");
  });

  it("toggles the source marker [ ] -> [x] on click", () => {
    const view = makeFullEditor("- [ ] task", 0);
    renderedBox(view).click();
    expect(text(view)).toBe("- [x] task");
  });

  it("toggles [x] -> [ ] on click", () => {
    const view = makeFullEditor("- [x] task", 0);
    renderedBox(view).click();
    expect(text(view)).toBe("- [ ] task");
  });
});

function renderedBox(view: EditorView): HTMLInputElement {
  const box = view.contentDOM.querySelector(".cm-task-checkbox");
  if (!(box instanceof HTMLInputElement)) throw new Error("no checkbox rendered");
  return box;
}

describe("a task checkbox below an edit", () => {
  afterEach(destroyEditors);

  it("keeps its element while text above it changes", () => {
    const view = makeFullEditor("Typing here.\n\n- [ ] task\n", 0);
    const before = view.contentDOM.querySelector(".cm-task-checkbox");
    expect(before).not.toBeNull();
    for (let i = 0; i < 3; i++) view.dispatch({ changes: { from: 6, insert: "x" }, userEvent: "input.type" });
    expect(view.contentDOM.querySelector(".cm-task-checkbox")).toBe(before);
  });

  it("toggles its own marker after the text above it changed", () => {
    const view = makeFullEditor("Typing here.\n\n- [ ] task\n", 0);
    for (let i = 0; i < 3; i++) view.dispatch({ changes: { from: 6, insert: "x" }, userEvent: "input.type" });
    renderedBox(view).click();
    expect(text(view)).toBe("Typingxxx here.\n\n- [x] task\n");
  });
});
