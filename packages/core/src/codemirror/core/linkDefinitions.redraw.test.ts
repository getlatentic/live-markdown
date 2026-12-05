// @vitest-environment jsdom
/**
 * A definition the parser reaches after the note opened turns its `[label]`
 * into a link without any edit: the painter draws again when the labels
 * change, not only when the text does.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, it } from "vitest";

import { markdownDecorationsPlugin } from "./plugin";

let view: EditorView | null = null;
afterEach(() => {
  view?.destroy();
  view = null;
});

it("draws [label] as a link once the parser reaches its definition", () => {
  const filler = "A paragraph of plain prose that only takes up room.\n\n".repeat(8_000);
  const doc = `See [far] here.\n\n${filler}[far]: /far\n`;
  // Built without the test harness, which parses the whole note first: the
  // view opens on the part a first parse covers, as the editor does.
  const parent = document.body.appendChild(document.createElement("div"));
  view = new EditorView({ parent, state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), markdownDecorationsPlugin] }) });
  expect(syntaxTree(view.state).length).toBeLessThan(doc.length);
  expect(view.contentDOM.querySelector(".cm-link")).toBeNull();

  ensureSyntaxTree(view.state, doc.length, 10_000);
  view.dispatch({});
  expect(view.contentDOM.querySelector(".cm-link")?.textContent).toBe("far");
});
