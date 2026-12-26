/**
 * CodeMirror lays out lines from the heights it measures. A line below a
 * block widget is drawn where the editor thinks it is only if the widget's
 * height is measured whole and measured again when it changes: a margin is
 * left out of the measure, and a formula or diagram that grows once it
 * renders is not measured again in a note shorter than the window
 * (`widgetResized`). Either leaves a click landing on the line above the one
 * clicked.
 */
import { afterEach, describe, expect, it } from "vitest";

import { createMarkdownEditor } from "../../createMarkdownEditor";
import { mathTypesettingSettled } from "../math/mathWidget";

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

let destroy: (() => void) | null = null;
afterEach(() => {
  destroy?.();
  destroy = null;
});

async function open(doc: string) {
  const parent = document.body.appendChild(document.createElement("div"));
  parent.style.cssText = "width:700px;height:800px";
  const editor = createMarkdownEditor(parent, { value: doc, onChange: () => {} });
  editor.view.dom.style.height = "100%";
  destroy = () => {
    editor.destroy();
    parent.remove();
  };
  await mathTypesettingSettled();
  const start = performance.now();
  while (editor.view.contentDOM.querySelector(".cm-mermaid-block--pending")) {
    if (performance.now() - start > 30_000) throw new Error("the diagram never rendered");
    await frame();
  }
  for (let i = 0; i < 4; i++) await frame();
  return editor.view;
}

describe("a line below a block widget", () => {
  it.each([
    ["display math", "Above.\n\n$$\nx^2 + y^2\n$$\n\nBelow the block.\n"],
    ["an HTML block", "Above.\n\n<div>\nhtml block\n</div>\n\nBelow the block.\n"],
    ["a diagram", "Above.\n\n```mermaid\ngraph TD\n  A --> B\n```\n\nBelow the block.\n"],
  ])("sits where the editor thinks it does, below %s", async (_name, doc) => {
    const view = await open(doc);
    const at = doc.indexOf("Below");
    const drawn = view.domAtPos(at).node;
    const line = (drawn instanceof HTMLElement ? drawn : drawn.parentElement)?.closest(".cm-line");
    expect(line).toBeTruthy();
    // The editor measures a formula again a moment after its fonts are in.
    const isOffBy = () => Math.abs(view.lineBlockAt(at).top - (line!.getBoundingClientRect().top - view.documentTop));
    await expect.poll(isOffBy, { timeout: 5_000 }).toBeLessThan(1);
  });
});
