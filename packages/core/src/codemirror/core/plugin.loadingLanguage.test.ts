// @vitest-environment jsdom
/**
 * While a fenced block's language loads, the parse never counts as finished.
 * Drawing the screen must not parse only to the viewport's end then: that
 * leaves a tree cut short of the document, so every whole-tree lookup parses
 * the document again and the last table falls back to source.
 */
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { LanguageDescription, ParseContext, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { mathPlugin } from "../math";
import { mathScanRule } from "../math/mathScanRule";
import { tableField } from "../table/tableField";
import { inlineScanRulesFacet } from "./inlineScan";
import { markdownDecorationsPlugin } from "./plugin";

const neverLoads = LanguageDescription.of({ name: "Slow", alias: ["slow"], load: () => new Promise(() => {}) });

type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;
const context = ParseContext.prototype as unknown as { work: Work };
const work = context.work;
let rounds = 0;
context.work = function (until, upto) {
  rounds += 1;
  return work.call(this, until, upto);
};

let view: EditorView | null = null;
afterEach(() => {
  view?.destroy();
  view = null;
});

function open(tail: string): EditorView {
  let doc = "intro\n\n```slow\nstill loading\n```\n\n";
  for (let i = 0; i < 400; i++) doc += `| a${i} | $b$ |\n|---|---|\n| ${i} | c |\n\n`;
  doc = doc.slice(0, -2) + tail;
  const parent = document.body.appendChild(document.createElement("div"));
  const extensions = [markdown({ base: markdownLanguage, codeLanguages: [neverLoads] }), markdownDecorationsPlugin, tableField, mathPlugin, inlineScanRulesFacet.of(mathScanRule)];
  view = new EditorView({ parent, state: EditorState.create({ doc, extensions }) });
  ensureSyntaxTree(view.state, doc.length, 5_000);
  view.dispatch({});
  return view;
}

const tables = (state: EditorState): number => {
  let n = 0;
  state.field(tableField).between(0, state.doc.length, () => void n++);
  return n;
};

describe("typing near the top while a fenced language loads", () => {
  it.each(["", "\n", "\n\n"])("keeps the tree covering the document (ends with %j)", (tail) => {
    const editor = open(tail);
    for (let key = 0; key < 5; key++) {
      editor.dispatch({ changes: { from: 2, insert: "x" } });
      expect(syntaxTree(editor.state).length, `key ${key}`).toBe(editor.state.doc.length);
    }
    editor.dispatch({ selection: { anchor: 1 } });
    expect(tables(editor.state)).toBe(400);
  });

  it("parses a bounded number of rounds per key", () => {
    const editor = open("");
    editor.dispatch({ changes: { from: 2, insert: "x" } });
    rounds = 0;
    for (let key = 0; key < 5; key++) editor.dispatch({ changes: { from: 2, insert: "x" } });
    expect(rounds / 5).toBeLessThanOrEqual(2);
  });
});
