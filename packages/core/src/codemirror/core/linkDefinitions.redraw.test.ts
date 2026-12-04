// @vitest-environment jsdom
/**
 * A definition the parser reaches after the note opened turns its `[label]`
 * into a link without any edit: the painter draws again when the labels
 * change, not only when the text does.
 */
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { afterEach, expect, it } from "vitest";

import { destroyEditors, makeEditor } from "./editorTestHarness";

afterEach(destroyEditors);

it("draws [label] as a link once the parser reaches its definition", () => {
  const filler = "A paragraph of plain prose that only takes up room.\n\n".repeat(8_000);
  const doc = `See [far] here.\n\n${filler}[far]: /far\n`;
  const view = makeEditor(doc, 0);
  expect(syntaxTree(view.state).length).toBeLessThan(doc.length);
  expect(view.contentDOM.querySelector(".cm-link")).toBeNull();

  ensureSyntaxTree(view.state, doc.length, 10_000);
  view.dispatch({});
  expect(view.contentDOM.querySelector(".cm-link")?.textContent).toBe("far");
});
