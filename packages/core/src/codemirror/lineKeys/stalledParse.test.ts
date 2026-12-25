// @vitest-environment jsdom
/**
 * A key does the same on a busy machine as on an idle one. CodeMirror parses
 * within time budgets, and under load a budget runs out after one chunk; the
 * keys must not then read a tree that stops short of the line they edit.
 * Here every budget runs out after one chunk. The harness's own parse, which
 * has no budget to speak of, still finishes.
 */
import { ParseContext } from "@codemirror/language";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { marked, mount, press, unmount } from "./drive";

type Work = (this: ParseContext, until: unknown, upto?: number) => boolean;
const context = ParseContext.prototype as unknown as { work: Work };
const work = context.work;
const ONE_CHUNK = (): boolean => true;
/** Longer than any budget the editor sets, shorter than the harness's. */
const HARNESS_BUDGET_MS = 1000;

function stallBudgets(): void {
  context.work = function (until, upto) {
    const budgeted = typeof until === "number" && until < HARNESS_BUDGET_MS;
    return work.call(this, budgeted ? ONE_CHUNK : until, upto);
  };
}

const CASES: [string, string, string][] = [
  ["Backspace", "intro\n\n- one\n- ‸word text", "intro\n\n- one\n  ‸word text"],
  ["Backspace", "intro\n\n1. one\n- ‸word text", "intro\n\n1. one\n   ‸word text"],
  ["Backspace", "intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n‸", "intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |‸\n"],
  ["Backspace", "intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n## ‸word text", "intro\n\n| A | B |\n| --- | --- |\n| 1 | 2 |‸\n## word text"],
];

describe("keys on a machine too busy to parse within budget", () => {
  beforeEach(stallBudgets);
  afterEach(() => {
    context.work = work;
  });

  it.each(CASES)("%s in %j gives %j", (key, before, after) => {
    const view = mount(before);
    press(view, key);
    expect(marked(view)).toBe(after);
    unmount(view);
  });
});

describe("the same keys with time to parse", () => {
  it.each(CASES)("%s in %j gives %j", (key, before, after) => {
    const view = mount(before);
    press(view, key);
    expect(marked(view)).toBe(after);
    unmount(view);
  });
});
