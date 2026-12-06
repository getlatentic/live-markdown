// @vitest-environment jsdom
/**
 * Math is read when the note opens, from as much of it as the first parse
 * budget covered. A `$` in code below that point looks like prose then, so
 * the math must be read again once the parser reaches it — and the parser
 * arrives in a transaction that changes no text.
 */
import { ParseContext } from "@codemirror/language";
import { afterEach, expect, it } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import { mathPlugin } from "./mathPlugin";

type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;
const context = ParseContext.prototype as unknown as { work: Work };
const work = context.work;

afterEach(() => {
  context.work = work;
  destroyEditors();
});

it("a `$…$` in code below the first parsed chunk is not drawn once the parse reaches it", () => {
  // Every budget the editor sets runs out after one chunk; the harness's
  // own parse (5s) still finishes and hands the tree to the state.
  context.work = function (until, upto) {
    return work.call(this, typeof until === "number" && until < 1000 ? () => true : until, upto);
  };
  const doc = `${"para\n\n".repeat(50)}\`\`\`\n$x$\n\`\`\`\n`;
  const view = makeEditor(doc, 0, [mathPlugin]);
  let drawn = 0;
  view.state.field(mathPlugin).decorations.between(0, doc.length, () => void drawn++);
  expect(drawn).toBe(0);
});
