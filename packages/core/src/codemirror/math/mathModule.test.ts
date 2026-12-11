// @vitest-environment jsdom
// The math module draws math far down a long note in an editor that has
// nothing else driving the parse there: math is read as the parse reaches
// each line, so the module carries the parse to the end itself.
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { editorDialect } from "../editorDialect";
import { mathExtension } from "../extensions/mathExtension";
import { computeDecorations, mathPlugin } from "./mathPlugin";

afterEach(() => document.body.replaceChildren());

/** Resolves once `done` holds, checking every 50 ms for up to `ms`. */
async function until(done: () => boolean, ms: number): Promise<void> {
  for (const end = Date.now() + ms; !done() && Date.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 50));
}

it("draws the math at the end of a long note", async () => {
  const doc = `${"text\n\n".repeat(500_000)}last $x$\n`;
  const parent = document.body.appendChild(document.createElement("div"));
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [...editorDialect] }), ...(mathExtension.extensions ?? [])] }),
  });
  try {
    await until(() => syntaxTree(view.state).length === doc.length, 20_000);
    expect(syntaxTree(view.state).length).toBe(doc.length);
    const drawn = view.state.field(mathPlugin).decorations;
    expect(drawn.size).toBe(computeDecorations(view.state).decorations.size);
    expect(drawn.size).toBe(1);
  } finally {
    view.destroy();
  }
}, 30_000);
