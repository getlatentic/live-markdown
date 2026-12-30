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
    await type(/Mac/.test(navigator.platform) ? "{Meta>}z{/Meta}" : "{Control>}z{/Control}");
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

  it("shows its button with the pointer over it, and starts at its top", async () => {
    await userEvent.hover(editor.view.dom.querySelector(".cm-line")!);
    const shown = () => getComputedStyle(part(".cm-html-edit")).opacity;
    await expect.poll(shown).toBe("0");
    await userEvent.hover(part("b"));
    await expect.poll(shown).toBe("1");
    const edit = part(".cm-html-edit").getBoundingClientRect();
    expect(edit.width).toBe(edit.height);
  });
});

describe("the look of drawn HTML", () => {
  it("stays in its place, however wide a part of it is", () => {
    open('Above\n\n<div>\n<p style="width:300vw;box-shadow:0 0 0 999px red">wide</p>\n</div>\n\nBelow');
    const box = block()!;
    expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
    expect(editor.view.contentDOM.scrollWidth).toBeLessThanOrEqual(editor.view.contentDOM.clientWidth);
    const above = editor.view.dom.querySelector(".cm-line")!.getBoundingClientRect();
    expect(document.elementFromPoint(above.left + 5, above.top + above.height / 2)!.closest(".cm-html-block")).toBeNull();
  });

  it("is the note's, whatever the app has done to plain tags", () => {
    const reset = document.head.appendChild(document.createElement("style"));
    reset.textContent = "h2, p, ul, li, th, summary { margin: 0; padding: 0; font: inherit; list-style: none; }";
    open("<h2>A</h2>\n<p>b</p>\n<ul>\n<li>c</li>\n</ul>\n<table><tr><th>d</th></tr></table>");
    const styleOf = (tag: string) => getComputedStyle(part(tag));
    const block = editor.view.dom.querySelector(".cm-html-lines")!;
    expect(part("h2").getBoundingClientRect().top - block.getBoundingClientRect().top).toBeLessThan(16);
    expect([styleOf("h2").marginTop, styleOf("h2").paddingTop]).toEqual(["0px", "0px"]);
    expect(parseFloat(styleOf("p").marginTop)).toBeGreaterThan(0);
    expect(styleOf("ul").listStyleType).toBe("disc");
    expect(Number(styleOf("th").fontWeight)).toBeGreaterThanOrEqual(600);
    reset.remove();
  });
});
