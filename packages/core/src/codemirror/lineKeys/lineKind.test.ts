// @vitest-environment jsdom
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

  it("items with no empty line between them are not", () => {
    expect(looseAt("- a\n- b\n  - c", "c")).toBe(false);
  });
});
