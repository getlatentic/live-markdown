/**
 * @browser: typing at the edge of a drawn formula or diagram. WebKit places
 * natively typed text after the widget whichever edge the caret is at, so
 * jsdom cannot show where the text lands.
 */

import { userEvent } from "@vitest/browser/context";
import { afterEach, describe, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";
import { mathExtension, mermaidExtension } from "../extensions";

let editor: MarkdownEditor<string> | null = null;
let parent: HTMLDivElement | null = null;

afterEach(() => {
  editor?.destroy();
  parent?.remove();
  editor = null;
  parent = null;
});

const painted = () => new Promise((resolve) => setTimeout(resolve, 250));

async function typedAfter(doc: string, caret: number, keys: string): Promise<string> {
  parent = document.body.appendChild(document.createElement("div"));
  parent.style.width = "600px";
  editor = createMarkdownEditor<string>(parent, { value: doc, onChange: () => {}, extensions: [mathExtension, mermaidExtension] });
  await painted();
  editor.view.focus();
  editor.view.dispatch({ selection: { anchor: caret } });
  await userEvent.keyboard(keys);
  await painted();
  await userEvent.keyboard("zy");
  await painted();
  return editor.view.state.doc.toString();
}

const MATH = "a\n$$\nx\n$$\nb";
const SPACED = "a\n\n$$\nx\n$$\n\nb";
const DIAGRAM = "a\n```mermaid\ngraph\n```\nb";

describe("typing at the edge of a drawn block", () => {
  it.each([
    ["Right onto it", MATH, 1, "{ArrowRight}", "a\nzy\n$$\nx\n$$\nb"],
    ["Left onto it", MATH, 10, "{ArrowLeft}", "a\n$$\nx\n$$\nzy\nb"],
    ["Backspace below it", MATH, 10, "{Backspace}", "a\n$$\nx\n$$\nzy\nb"],
    ["Delete above it", MATH, 1, "{Delete}", "a\nzy\n$$\nx\n$$\nb"],
    ["Right from a blank line", SPACED, 2, "{ArrowRight}", "a\n\nzy\n$$\nx\n$$\n\nb"],
    ["Left from a blank line", SPACED, 11, "{ArrowLeft}", "a\n\n$$\nx\n$$\nzy\n\nb"],
    ["Right onto a diagram", DIAGRAM, 1, "{ArrowRight}", "a\nzy\n```mermaid\ngraph\n```\nb"],
  ])("after %s puts the text on its own line", async (_name, doc, caret, keys, expected) => {
    expect(await typedAfter(doc, caret, keys)).toBe(expected);
  });
});
