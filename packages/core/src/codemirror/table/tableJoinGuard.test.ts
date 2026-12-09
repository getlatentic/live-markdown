// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import type { EditorView } from "@codemirror/view";

import { mount, unmount } from "../lineKeys/drive";
import { joinsHeader } from "./tableJoinGuard";

const views: EditorView[] = [];
afterEach(() => views.splice(0).forEach(unmount));

/** The editor's state for `doc`, with its drawn tables, and its lines. */
const lines = (doc: string) => {
  const view = mount(`‸${doc}`);
  views.push(view);
  const { state } = view;
  return { state, line: (n: number) => state.doc.line(n) };
};

describe("joinsHeader", () => {
  it("finds a header written after an indent or a quote mark", () => {
    for (const doc of ["x\n| a | b |\n|---|---|", "- x\n  | a | b |\n  |---|---|", "> x\n> | a | b |\n> |---|---|"]) {
      const { state, line } = lines(doc);
      expect(joinsHeader(state, line(1), line(2)), doc).toBe(true);
    }
  });

  it("lets an empty line join a header", () => {
    const { state, line } = lines("- x\n\n  | a | b |\n  |---|---|");
    expect(joinsHeader(state, line(2), line(3))).toBe(false);
  });
});
