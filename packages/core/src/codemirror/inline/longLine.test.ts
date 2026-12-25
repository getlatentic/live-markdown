// @vitest-environment jsdom
/** What an edit costs in a paragraph written as one long line. */

import type { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { measureReads } from "../core/workCounters";
import { formatCommands } from "../format/formatCommands";
import { marked, mount, unmount } from "../lineKeys/drive";
import { breakStyled } from "./break";
import { replaceStyled } from "./edit";
import { excerpt } from "./excerpt";
import { restyle } from "./restyle";
import { withStyle } from "./style";

const BOLD = { name: "StrongEmphasis", open: "**", close: "**" };
const LINE = "some **bold** words, *more* `of` them ";

const EDITS: Record<string, (state: EditorState, from: number, to: number) => unknown> = {
  "a delete": (state, from, to) => replaceStyled(state, from, to),
  "a break": (state, from, to) => breakStyled(state, from, to, true),
  "bold": (state, from, to) => restyle(state, [{ from, to }], (inline, start, end) => withStyle(inline, start, end, BOLD)),
  "a copy": (state, from, to) => excerpt(state, from, to),
};

function steps(marked: string, edit: (typeof EDITS)[string]): number {
  const view = mount(marked);
  const { state } = view;
  const { from, to } = state.selection.main;
  const { treeSteps, collectionSteps } = measureReads(() => void edit(state, from, to));
  unmount(view);
  return treeSteps + collectionSteps;
}

describe.each(Object.entries(EDITS))("%s", (_name, edit) => {
  it("costs the same in a line ten times as long", () => {
    const [short, long] = [100, 1000].map((count) => steps(`${LINE.repeat(count)}«x **y** z» end ${LINE.repeat(count)}`, edit));
    expect(short).toBeGreaterThan(0);
    expect(long).toBeLessThanOrEqual(short * 1.4);
  });

  it("costs in step with its selection", () => {
    const [short, long] = [100, 1000].map((count) => steps(`«${LINE.repeat(count).trim()}» end`, edit));
    expect(long).toBeLessThanOrEqual(short * 14);
  });
});

it("bold on all of a long line and of long lines is bold on all of it", () => {
  const plain = "some words, *more* `of` them, ".repeat(100).trim();
  for (const [text, expected] of [
    [plain, `**«${plain}»**`],
    [`${plain}\n${plain}`, `**«${plain}**\n**${plain}»**`],
  ]) {
    const view = mount(`«${text}»`);
    formatCommands.toggleBold(view);
    expect(marked(view)).toBe(expected);
    formatCommands.toggleBold(view);
    expect(marked(view)).toBe(`«${text}»`);
    unmount(view);
  }
});
