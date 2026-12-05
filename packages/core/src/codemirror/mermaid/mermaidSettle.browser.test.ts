/**
 * @browser: a long note of mermaid diagrams settles where it is scrolled to.
 * A file of its own, so no diagram has rendered in the page before these
 * run: a render earlier in the same page hides the oracle swing the second
 * test guards against.
 */

import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it, vi } from "vitest";

import { createMarkdownEditor } from "../../createMarkdownEditor";
import { mermaidField } from "./mermaidPlugin";

describe("a note of many diagrams", () => {
  // Sources no other test renders, so every diagram starts unrendered. Each
  // prose line is over 20 characters, too long for CodeMirror to sample text
  // metrics from: the only short plain line on screen is a revealed code line.
  const diagram = (i: number) => ["```mermaid", "graph TD", `  Far${i} --> Away${i}`, `  Away${i} --> Off${i}`, "```"].join("\n");
  const doc = Array.from({ length: 15_000 }, (_, i) => `Diagram ${i} follows here.\n\n${diagram(i)}\n`).join("\n");

  function open(): { view: EditorView; done(): void } {
    const parent = document.createElement("div");
    parent.style.cssText = "width:800px;height:900px";
    document.body.appendChild(parent);
    const editor = createMarkdownEditor(parent, { value: doc, onChange: () => {} });
    editor.view.dom.style.height = "100%";
    return {
      view: editor.view,
      done() {
        editor.destroy();
        parent.remove();
      },
    };
  }

  const measure = (target: EditorView) => (target as unknown as { measure(): void }).measure();

  it("settles a jump into its middle within one layout pass", () => {
    // The diagram field alone: each placeholder drawn shorter than its
    // estimate pulls one more diagram into view on every layout pass.
    const short = Array.from({ length: 600 }, (_, i) => `Diagram ${i}.\n\n${diagram(i + 100_000)}\n`).join("\n");
    const parent = document.createElement("div");
    parent.style.cssText = "height:900px;overflow:auto";
    document.body.appendChild(parent);
    const state = EditorState.create({ doc: short, extensions: [markdown({ base: markdownLanguage }), mermaidField] });
    ensureSyntaxTree(state, short.length, 5000);
    const view = new EditorView({ state, parent });
    const warn = vi.spyOn(console, "warn");
    try {
      const middle = Math.floor(short.length / 2);
      view.dispatch({ selection: EditorSelection.cursor(middle), effects: EditorView.scrollIntoView(middle, { y: "center" }) });
      measure(view);
      expect(warn.mock.calls.map(([message]) => String(message))).toEqual([]);
    } finally {
      warn.mockRestore();
      view.destroy();
      parent.remove();
    }
  });

  it("settles when the caret steps into a diagram's source", async () => {
    const editor = open();
    const { view: v } = editor;
    const warn = vi.spyOn(console, "warn");
    try {
      const line = v.state.doc.lineAt(doc.indexOf("\nDiagram", Math.floor(doc.length / 2)) + 1).number;
      v.dispatch({ selection: EditorSelection.cursor(v.state.doc.line(line).from), effects: EditorView.scrollIntoView(v.state.doc.line(line).from, { y: "center" }) });
      measure(v);
      await vi.waitFor(() => expect(v.contentDOM.querySelector(".cm-mermaid-block--pending")).toBeNull(), { timeout: 20_000 });
      // Down from the prose line, over the blank and the opener, onto the
      // diagram's first source line.
      for (let step = 1; step <= 3; step++) {
        v.dispatch({ selection: EditorSelection.cursor(v.state.doc.line(line + step).from) });
        measure(v);
      }
      expect(warn.mock.calls.map(([message]) => String(message))).toEqual([]);
    } finally {
      warn.mockRestore();
      editor.done();
    }
  });
});
