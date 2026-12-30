// @vitest-environment jsdom
/** Blocks drawn behind the marks of a quote or the indent of an item. */
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { formExtension, htmlExtension, mermaidExtension } from "../extensions";
import { mount, type, unmount } from "../lineKeys/drive";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

const open = (note: string) => (view = mount(note, [formExtension, htmlExtension, mermaidExtension]));
const isDrawn = () => view!.dom.querySelector(".cm-form, .cm-html-lines, .cm-mermaid-block") !== null;

const BLOCKS = { form: ["```form", "A: 1", "```"], diagram: ["```mermaid", "graph TD", "```"], HTML: ["<p>", "a", "</p>"] };
const behind = (prefix: string, lines: readonly string[]) => lines.map((line) => prefix + line).join("\n");

describe.each(Object.entries(BLOCKS))("a %s", (_name, lines) => {
  it.each(["", "> ", "> > "])("stays drawn while text is typed above it, behind %j", (prefix) => {
    open(`‸b\n\n${behind(prefix, lines)}`);
    expect(isDrawn()).toBe(true);
    type(view!, "v");
    expect(isDrawn()).toBe(true);
  });

  it("is drawn with the caret in front of it, behind the marks", () => {
    open(`‸b\n\n${behind("> ", lines)}`);
    view!.dispatch({ selection: { anchor: 5 } });
    expect(isDrawn()).toBe(true);
    view!.dispatch({ selection: { anchor: view!.state.doc.line(4).to } });
    expect(isDrawn()).toBe(false);
  });
});
