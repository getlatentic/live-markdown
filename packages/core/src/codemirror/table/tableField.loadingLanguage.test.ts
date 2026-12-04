import { LanguageDescription, ParseContext, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { docTree } from "../core/codeContext";
import { treeAt } from "../core/treeAt";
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

/** The state once the parse has reached the end, with that tree installed.
 *  It is built with only a first chunk parsed on creation, as on a busy
 *  machine, so the tests do not depend on how far that first parse got. */
function loadingState(tables: number): EditorState {
  const doc = noteWithTables(tables);
  context.work = function (_until, upto) {
    return work.call(this, () => true, upto);
  };
  const created = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, codeLanguages: [neverLoads] })] });
  context.work = work;
  ensureSyntaxTree(created, doc.length, 5_000);
  // `ensureSyntaxTree` parses but installs the tree only on the next transaction.
  return created.update({}).state;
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

  it("answers a position or the whole document from the tree that covers it", () => {
    const state = loadingState(40);
    countParseRounds();
    for (let pos = 0; pos < state.doc.length; pos += 97) treeAt(state, pos);
    docTree(state);
    expect(rounds).toBe(0);
  });

  it("renders cells without parsing again while the installed tree stops short of the end", () => {
    // Half the note parsed and installed, as when the parser lags: no
    // whole-tree request can be answered from the installed tree, so a cell
    // must not make one.
    const doc = noteWithTables(400);
    const created = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, codeLanguages: [neverLoads] })] });
    ensureSyntaxTree(created, doc.length / 2, 5_000);
    const state = created.update({}).state;
    expect(syntaxTree(state).length).toBeLessThan(doc.length);
    countParseRounds();
    let tables = 0;
    allTables(state).between(0, state.doc.length, () => {
      tables += 1;
    });
    expect(tables).toBeGreaterThan(0);
    expect(rounds).toBe(0);
  });

  it("still sees the fence while its language loads", () => {
    const state = loadingState(1);
    const pos = state.doc.toString().indexOf("still");
    let node: { name: string; parent: unknown } | null = treeAt(state, pos).resolveInner(pos, 1);
    const names: string[] = [];
    for (; node; node = node.parent as typeof node) names.push(node.name);
    expect(names).toContain("FencedCode");
  });
});
