// @vitest-environment jsdom
/**
 * Math is read when the note opens, from as much of it as the first parse
 * budget covered. A `$` in code below that point looks like prose then, so
 * the math must be read again once the parser reaches it — and the parser
 * arrives in a transaction that changes no text.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ParseContext, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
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

it("text typed above where the parser stopped does not read the whole note again", () => {
  // The parser has not moved on: the tree stops where it stopped, shifted by
  // the typing. Read again from scratch, every formula below gets a new
  // widget; kept, it keeps the one it had.
  context.work = function (until, upto) {
    return work.call(this, typeof until === "number" && until < 1000 ? () => true : until, upto);
  };
  const doc = `first line\n\n${"para\n\n".repeat(50)}$b$\n`;
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), mathPlugin] });
  const widgetAt = (s: EditorState, pos: number) => {
    let value: unknown = null;
    s.field(mathPlugin).decorations.between(pos, pos + 1, (_from, _to, deco) => void (value = deco));
    return value;
  };
  const typed = " and more words typed on the first line";
  const next = state.update({ changes: { from: "first".length, insert: typed } }).state;
  expect(syntaxTree(next).length).toBeGreaterThan(syntaxTree(state).length);
  expect(syntaxTree(next).length).toBeLessThanOrEqual(syntaxTree(state).length + typed.length);
  expect(widgetAt(next, doc.indexOf("$b$") + typed.length)).toBe(widgetAt(state, doc.indexOf("$b$")));
});
