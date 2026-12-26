// @vitest-environment jsdom
/** A file is saved with the line endings and the byte order mark it was opened with. */

import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { selectionSnapshot } from "./codemirror/selectionSnapshot";
import { createMarkdownEditor, type MarkdownEditor } from "./createMarkdownEditor";
import { parseFrontmatter, serializeMarkdown, setFrontmatterField } from "./frontmatter";

let editor: MarkdownEditor | null = null;
const onChange = vi.fn();

function open(value: string, draft?: string): MarkdownEditor {
  editor?.destroy();
  editor = createMarkdownEditor(document.createElement("div"), { value, draft, filePath: "a.md", onChange });
  return editor;
}

function insert(text: string, at: number): void {
  editor?.view.dispatch({ changes: { from: at, insert: text }, userEvent: "input.type" });
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 0);
  onChange.mockClear();
});

afterEach(() => {
  editor?.destroy();
  editor = null;
  vi.unstubAllGlobals();
});

describe("a file with Windows line endings", () => {
  const NOTE = "# Title\r\n\r\none **b** two\r\n- item\r\n";

  it("keeps them when a letter is typed", () => {
    open(NOTE);
    insert("Z", "# Title".length);
    editor?.flush();
    expect(onChange).toHaveBeenCalledExactlyOnceWith(NOTE.replace("Title", "TitleZ"), []);
  });

  it("gives them to new lines, typed or pasted", () => {
    open(NOTE);
    insert("new\npasted\r\n", 0);
    expect(editor?.getValue()).toBe(`new\r\npasted\r\n${NOTE}`);
  });

  it("is not changed by opening it", () => {
    open(NOTE);
    expect(editor?.pendingEdit()).toBeNull();
    editor?.flush();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps them across a mode change, a switch of document and a draft", () => {
    open(NOTE);
    editor?.setMode("source");
    expect(editor?.getValue()).toBe(NOTE);
    editor?.setDocument("other\n", "b.md");
    expect(editor?.getValue()).toBe("other\n");
    editor?.setDocument(NOTE, "a.md");
    expect(editor?.getValue()).toBe(NOTE);
    open("old\n", NOTE);
    expect(editor?.getValue()).toBe(NOTE);
  });

  it("takes the endings of the text a host puts in", () => {
    open(NOTE);
    editor?.setValue("one\ntwo\n");
    expect(editor?.getValue()).toBe("one\ntwo\n");
    editor?.setValue(NOTE);
    expect(editor?.getValue()).toBe(NOTE);
  });

  it("counts them in the byte range of a selection, and quotes the file's text", () => {
    const { view } = open("é\r\nsecond\r\nthird\r\n");
    view.dispatch({ selection: { anchor: 2, head: 14 } });
    expect(selectionSnapshot(view.state)).toEqual({ range: { start: 4, end: 17 }, text: "second\r\nthird" });
  });
});

describe("front matter", () => {
  const NOTE = "---\r\ntitle: x\r\ntags:\r\n  - a\r\n---\r\n\r\n# Title\r\n";

  it("keeps the endings of its own lines", () => {
    open(NOTE);
    insert("Z", "# Title".length);
    expect(editor?.getValue()).toBe(NOTE.replace("Title", "TitleZ"));
  });

  it("keeps them when it ends the file", () => {
    const block = "---\r\ntitle: x\r\n---";
    expect(serializeMarkdown(parseFrontmatter(block))).toBe(block);
  });

  it("is written with the file's endings when a field is set", () => {
    expect(setFrontmatterField("---\r\na: 1\r\n---\r\ntext\r\n", "b", 2)).toBe("---\r\na: 1\r\nb: 2\r\n---\r\ntext\r\n");
    expect(setFrontmatterField("text\r\n", "b", 2)).toBe("---\r\nb: 2\r\n---\r\ntext\r\n");
  });
});

describe("a file that starts with a byte order mark", () => {
  const MARK = "\uFEFF";

  it.each(["# Title\n\ntext\n", "---\ntitle: x\n---\n\n# Title\n", "---\r\ntitle: x\r\n---\r\n\r\n# Title\r\n", ""])("is shown without it and saved with it: %j", (note) => {
    const { view } = open(MARK + note);
    expect(view.state.doc.toString()).not.toContain(MARK);
    expect(editor?.pendingEdit()).toBeNull();
    insert("Z", view.state.doc.line(1).to);
    expect(editor?.getValue()).toBe(MARK + (note.replace("# Title", "# TitleZ") || "Z"));
  });

  it("has its first line and its front matter read", () => {
    const { view } = open(`${MARK}---\ntitle: x\n---\n# Title\n`);
    expect(view.contentDOM.querySelector(".cm-heading--1")?.textContent).toContain("Title");
    expect(parseFrontmatter(`${MARK}---\ntitle: x\n---\ntext`)).toMatchObject({ frontmatter: { title: "x" }, body: "text" });
    expect(setFrontmatterField(`${MARK}text`, "a", 1)).toBe(`${MARK}---\na: 1\n---\ntext`);
    expect(setFrontmatterField(`${MARK}---\na: 1\n---\ntext`, "a", null)).toBe(`${MARK}text`);
  });

  it("gets none from a file that has none", () => {
    open(`${MARK}one`);
    editor?.setValue("two");
    expect(editor?.getValue()).toBe("two");
  });
});

describe("any mix of line endings", () => {
  const line = fc.constantFrom("", "a", "**b** c", "- item", "é 𝒳");
  const ending = fc.constantFrom("\n", "\r\n", "\r");
  // An empty line between "\r" and "\n" endings would read as one "\r\n".
  const file = fc.array(fc.tuple(line, ending), { minLength: 1, maxLength: 12 }).map((rows) => rows.map(([text, end]) => (text || "x") + end));

  it("is kept on every line an edit does not touch", () => {
    fc.assert(
      fc.property(file, fc.nat(), fc.constantFrom("Z", "Z\nY", ""), (rows, pick, text) => {
        const { view } = open(rows.join(""));
        expect(editor?.getValue()).toBe(rows.join(""));
        const at = pick % rows.length;
        const { from, to } = view.state.doc.line(at + 1);
        view.dispatch({ changes: { from, to, insert: text } });
        const saved = editor?.getValue() ?? "";
        const [before, after] = [rows.slice(0, at).join(""), rows.slice(at + 1).join("")];
        expect(saved.startsWith(before)).toBe(true);
        expect(saved.endsWith((/[\r\n]+$/.exec(rows[at])?.[0] ?? "") + after)).toBe(true);
        expect(saved.slice(before.length, saved.length - after.length).replace(/\r\n?/g, "\n")).toBe(`${text}\n`);
      }),
    );
  });

  it("follows the lines when others are added or removed above", () => {
    open("one\r\ntwo\r\nthree\nfour\r\n");
    insert("zero\n", 0);
    expect(editor?.getValue()).toBe("zero\r\none\r\ntwo\r\nthree\nfour\r\n");
    editor?.view.dispatch({ changes: { from: 0, to: 13 } });
    expect(editor?.getValue()).toBe("three\nfour\r\n");
  });
});
