// @vitest-environment jsdom
import { syntaxTree } from "@codemirror/language";
import { EditorSelection } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import { kindOfLine, lineState } from "./lineKind";

/** The kind of every line of `doc`. */
function kinds(doc: string): string[] {
  const view = makeEditor(doc, 0);
  return Array.from({ length: view.state.doc.lines }, (_, i) => kindOfLine(view.state, i + 1));
}

describe("line kinds come from the parser", () => {
  afterEach(destroyEditors);

  it("a fence inside a quote is a fence", () => {
    expect(kinds("> ```\n> x\n> ```")).toEqual(["fence", "code", "fence"]);
  });

  it("a shorter run of backticks inside a longer fence is code", () => {
    expect(kinds("````\n```\nx\n```\n````")).toEqual(["fence", "code", "code", "code", "fence"]);
  });

  it("an empty line of a quote is told apart in a list", () => {
    expect(kinds("> x\n>\n> - a\n>   more\n>\n>\n> - b")).toEqual(["quote", "emptyQuote", "quotedItem", "quotedContinuation", "quotedGap", "quotedGap", "quotedItem"]);
  });

  it("a line of a quote is an item's further line only when it is indented under it", () => {
    expect(kinds("> - a\n>  b\n>")).toEqual(["quotedItem", "quote", "emptyQuote"]);
  });

  it("a fence with an info string is a fence", () => {
    expect(kinds("```ts\nx\n```")).toEqual(["fence", "code", "fence"]);
  });
});

describe("a loose list is one with an empty line in front of an item", () => {
  afterEach(destroyEditors);

  function looseAt(doc: string, at: string): boolean {
    const view = makeEditor(doc, 0);
    view.dispatch({ selection: EditorSelection.cursor(doc.indexOf(at)) });
    return lineState(view.state).loose;
  }

  it("an empty line between two items makes it loose", () => {
    expect(looseAt("- a\n\n- b", "b")).toBe(true);
  });

  it("list-like code inside an item does not", () => {
    expect(looseAt("- a\n\n  ```\n  x\n\n  - y\n  ```\n- b", "b")).toBe(false);
  });

  it("an empty line in front of a nested item makes the outer list loose", () => {
    expect(looseAt("- a\n  - b\n\n  - c\n- d", "d")).toBe(true);
  });

  it("an empty line in front of a nested ordered item makes it loose", () => {
    expect(looseAt("- zero\n\n   1. word", "word")).toBe(true);
  });

  it("two empty lines in front of an item make it loose", () => {
    expect(looseAt("- a\n\n\n- b", "b")).toBe(true);
  });

  it("items with no empty line between them are not", () => {
    expect(looseAt("- a\n- b\n  - c", "c")).toBe(false);
  });
});

describe("finding a loose list", () => {
  afterEach(destroyEditors);

  it("does not walk the items of a long tight list", () => {
    let doc = "";
    for (let i = 0; i < 2_000; i++) doc += `- item **${i}** with \`code\`\n`;
    const view = makeEditor(doc, 0);
    view.dispatch({ selection: EditorSelection.cursor(doc.length - 3) });
    const tree = syntaxTree(view.state) as unknown as { constructor: { prototype: { iterate: Iterate } } };
    const proto = tree.constructor.prototype;
    const iterate = proto.iterate;
    let entered = 0;
    proto.iterate = function (spec) {
      const enter = spec.enter;
      return iterate.call(this, { ...spec, enter: (node: unknown) => (entered++, enter(node)) });
    };
    try {
      expect(lineState(view.state).loose).toBe(false);
    } finally {
      proto.iterate = iterate;
    }
    expect(entered).toBeLessThan(100);
  });
});

type Iterate = (this: unknown, spec: { enter: (node: unknown) => unknown; [key: string]: unknown }) => void;

describe("the lines of a table written after a quote mark or an indent", () => {
  afterEach(destroyEditors);

  it("are all table lines, its header among them", () => {
    expect(kinds("> | a | b |\n> |---|---|\n> | 1 | 2 |")).toEqual(["table", "table", "table"]);
    expect(kinds("- x\n\n  | a | b |\n  |---|---|\n  | 1 | 2 |").slice(2)).toEqual(["table", "table", "table"]);
  });
});
