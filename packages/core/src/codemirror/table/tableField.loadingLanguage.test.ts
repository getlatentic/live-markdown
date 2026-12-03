import { LanguageDescription, ParseContext, ensureSyntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { allTables } from "./tableField";

/**
 * While a fenced block's language loads, its range is a placeholder and the
 * parse never counts as finished, so every request for the whole tree parses
 * the document again. Reading the tables must not ask for one per cell: a
 * 2 MB note with thousands of tables froze for 40 seconds on opening.
 */

const neverLoads = LanguageDescription.of({ name: "Slow", alias: ["slow"], load: () => new Promise(() => {}) });

function noteWithTables(tables: number): string {
  let doc = "```slow\nstill loading\n```\n\n";
  for (let i = 0; i < tables; i++) doc += `| a${i} | \`b $x$\` |\n|---|---|\n| ${i} | **c** |\n\n`;
  return doc;
}

/** One round of parse work; CodeMirror marks the method internal. */
type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;
const context = ParseContext.prototype as unknown as { work: Work };
const work = context.work;
let rounds = 0;
afterEach(() => {
  context.work = work;
});

function countParseRounds(): void {
  rounds = 0;
  context.work = function (until, upto) {
    rounds += 1;
    return work.call(this, until, upto);
  };
}

function loadingState(tables: number): EditorState {
  const doc = noteWithTables(tables);
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, codeLanguages: [neverLoads] })] });
  ensureSyntaxTree(state, doc.length, 5_000);
  return state;
}

describe("reading tables while a fenced language loads", () => {
  it("the fence really is a placeholder, so a whole-tree request parses again", () => {
    const state = loadingState(40);
    countParseRounds();
    ensureSyntaxTree(state, state.doc.length, 5_000);
    ensureSyntaxTree(state, state.doc.length, 5_000);
    expect(rounds).toBe(2);
  });

  it("reads every table without parsing the document again", () => {
    const state = loadingState(40);
    countParseRounds();
    let tables = 0;
    allTables(state).between(0, state.doc.length, () => {
      tables += 1;
    });
    expect(tables).toBe(40);
    expect(rounds).toBe(0);
  });
});
