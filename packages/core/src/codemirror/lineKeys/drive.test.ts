// @vitest-environment jsdom
/**
 * The line-key checks read the state's syntax tree after every key. On a busy
 * machine a transaction parses only part of the document, so the driver must
 * leave the whole tree installed, not just finished somewhere off the state.
 */
import { ParseContext, syntaxTree } from "@codemirror/language";
import { afterEach, expect, it } from "vitest";

import { parseWhole } from "../core/editorTestHarness";
import { mount, unmount } from "./drive";

type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;
const context = ParseContext.prototype as unknown as { work: Work };
const work = context.work;

afterEach(() => {
  context.work = work;
});

it("installs the whole tree after a key, even when a transaction parses one chunk", () => {
  // A transaction's parse gets 20 ms; a busy machine finishes one chunk.
  context.work = function (until, upto) {
    return work.call(this, until === 20 ? () => true : until, upto);
  };
  const view = mount("para\n\n".repeat(2000) + "end‸");
  try {
    expect(syntaxTree(view.state).length).toBe(view.state.doc.length);
    view.dispatch({ changes: { from: 0, insert: "x" } });
    expect(syntaxTree(view.state).length).toBeLessThan(view.state.doc.length);
    parseWhole(view);
    expect(syntaxTree(view.state).length).toBe(view.state.doc.length);
  } finally {
    unmount(view);
  }
});
