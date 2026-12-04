/**
 * The tree the parser keeps up to date edit by edit is the tree a fresh
 * parse of the same text gives, also when the parse of each edit was cut
 * short: every reader that trusts the incremental tree depends on it.
 */
import { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, type EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { withParseBudget } from "./parseBudget";
import { parsed, parsedState } from "./randomEdits";

/** `doc` after `edits`, each parsed for one chunk only, then to its end. */
function editedCutShort(doc: string, edits: ChangeSpec[]): EditorState {
  let state = parsedState(doc, []);
  for (const changes of edits) state = withParseBudget("one chunk per transaction", () => state.update({ changes }).state);
  return parsed(state);
}

describe("the incremental tree after parses cut short", () => {
  it("is the fresh tree after a definition and a list marker are typed below a lazy fence line", () => {
    const doc = "- two with a long line\n  t```mermaid\nhat continuelazily\n- three\n  second paragraph of three\n  const inItem = 1;\n\n quote- d line\n";
    const state = editedCutShort(doc, [{ from: 128, insert: "[three]: /3" }, { from: 112, insert: "-" }]);
    expect(syntaxTree(state).toString()).toBe(syntaxTree(parsedState(state.doc.toString(), [])).toString());
  });
});
