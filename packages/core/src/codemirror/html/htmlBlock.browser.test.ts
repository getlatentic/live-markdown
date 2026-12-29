/** @browser: drawn HTML under a real keyboard and pointer. */

import { ensureSyntaxTree } from "@codemirror/language";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";
import { openHtmlFacet } from "./htmlEditing";
import type { HtmlBlock } from "./putHtml";

const HTML = '<details>\n<summary>Title</summary>\n<p>Under it</p>\n</details>\n<p><a href="https://example.com/">link</a> <b>words</b></p>';
const NOTE = `Above\n\n${HTML}\n\nBelow`;

let editor: MarkdownEditor;
let parent: HTMLElement;
let opened: HtmlBlock[];

function open(value: string): void {
  const extensions = [openHtmlFacet.of((_view, block) => void opened.push(block))];
  editor = createMarkdownEditor(parent, { value, onChange: () => {}, extensions: [{ name: "test", version: "0", description: "", extensions }] });
  ensureSyntaxTree(editor.view.state, value.length, 5000);
  editor.view.dispatch({});
}

beforeEach(() => {
  opened = [];
  parent = document.body.appendChild(document.createElement("div"));
});

afterEach(() => {
  editor.destroy();
  parent.remove();
});

const text = (): string => editor.view.state.doc.toString();
const block = (): HTMLElement | null => editor.view.dom.querySelector<HTMLElement>(".cm-html-lines");
const part = (selector: string): HTMLElement => block()!.querySelector<HTMLElement>(selector)!;
const type = (keys: string): Promise<void> => userEvent.keyboard(keys);
const measured = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

describe("drawn HTML", () => {
  beforeEach(() => open(NOTE));

  it("is selected by a click, and taken out whole", async () => {
    await userEvent.click(part("b"));
    expect(block()!.classList.contains("cm-html--selected")).toBe(true);
    await type("{Backspace}");
    expect(text()).not.toContain("details");
    await type("{Meta>}z{/Meta}");
    expect(text()).toBe(NOTE);
  });

  it("opens on a double-click, on Enter and with its button", async () => {
    await userEvent.dblClick(part("b"));
    await userEvent.click(part("b"));
    await type("{Enter}");
    await userEvent.hover(block()!);
    await userEvent.click(part(".cm-html-edit"));
    expect(opened.map(({ html }) => html)).toEqual([HTML, HTML, HTML]);
    expect(text()).toBe(NOTE);
  });

  it("opens a part of it with a click, and the text under it is still where it is clicked", async () => {
    const before = block()!.offsetHeight;
    await userEvent.click(part("summary"));
    await measured();
    expect(block()!.offsetHeight).toBeGreaterThan(before);
    const below = [...editor.view.dom.querySelectorAll<HTMLElement>(".cm-line")].find((line) => line.textContent === "Below")!;
    await userEvent.click(below);
    await type("{End}!");
    expect(text()).toBe(`${NOTE}!`);
  });

  it("does not take the page away with a link", async () => {
    const address = location.href;
    await userEvent.click(part("a"));
    expect(location.href).toBe(address);
    expect(opened).toEqual([]);
  });

  it("stays drawn while text is typed above and below it", async () => {
    for (const words of ["Above", "Below"]) {
      const line = [...editor.view.dom.querySelectorAll<HTMLElement>(".cm-line")].find((each) => each.textContent === words)!;
      await userEvent.click(line);
      await type("{End} more");
      expect(block()).not.toBeNull();
    }
    expect(text()).toBe(`Above more\n\n${HTML}\n\nBelow more`);
  });

  it("has the bold words and the edges of its box", () => {
    expect(Number(getComputedStyle(part("b")).fontWeight)).toBeGreaterThanOrEqual(600);
    const [box, last] = [block()!.getBoundingClientRect(), part("a").getBoundingClientRect()];
    expect(last.bottom).toBeLessThanOrEqual(box.bottom);
  });
});
