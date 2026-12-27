// @vitest-environment jsdom
/**
 * Every action above and at the start of a long list costs what it does on a
 * short one. The few that read the list have a limit for each item.
 */
import { history } from "@codemirror/commands";
import { forceParsing } from "@codemirror/language";
import { describe, expect, it } from "vitest";

import { richCopy } from "../clipboard/copyRich";
import { measureReads, type Reads, readsAsMuch } from "../core/workCounters";
import { mathExtension } from "../extensions";
import { mount, unmount } from "../lineKeys/drive";
import { type Action, ACTIONS } from "./actions";

const [SHORT, LONG] = [100, 1000];

/** The places at the start of a list of `mark` items, and right above it. */
const headsOf = (mark: string): readonly string[] => {
  const inside = " ".repeat(mark.startsWith("1.") ? 3 : 2);
  return [
    `${mark} ‸`,
    `${mark} ‸word`,
    `${mark} wo‸rd`,
    `${mark} «word»`,
    `${mark} \n${mark} ‸word`,
    `${mark} \n${inside}wo‸rd`,
    `${mark} a\n‸\n${mark} b`,
    `text‸\n\n${mark} b`,
    `${mark} a\n${inside}${mark} ‸b`,
    `text\n${mark} ‸b`,
    `text\n${mark} «b»`,
  ];
};

const NESTS = /^(?:Tab|Shift-Tab|Mod-[[\]])$/;
const STARTS_LIST = /^(?:[-+#], then a letter|paste a page's list|toggle(?:Bullet|Ordered|Task)List)$/;

/** Steps in the tree for each item: the item's lists are numbered, a list is
 *  joined onto the one below or parted from it, or text goes past the list. */
function stepsPerItem({ name }: Action, head: string): number {
  if (NESTS.test(name)) return 30;
  if (STARTS_LIST.test(name) && /‸\n/.test(head)) return 75;
  if (name === "Alt-ArrowDown" && head.startsWith("text")) return 400;
  return 0;
}

/** What `action` reads with the caret in `head` above `items` more items,
 *  which count on from 2 for the mark `2.`. The
 *  test itself looks for the place to drop at, so that is not counted. */
function readsOf(action: Action, head: string, mark: string, items: number): Reads {
  const list = Array.from({ length: items }, (_, i) => `${mark === "2." ? `${i + 2}.` : mark} item ${String(i).padStart(4, "0")}`);
  const view = mount(`${head}\n${list.join("\n")}`, [mathExtension, { name: "watched", version: "1.0.0", extensions: [history(), richCopy] }]);
  try {
    forceParsing(view, view.state.doc.length, 1e9);
    return measureReads(() => action.run(view));
  } finally {
    unmount(view);
  }
}

describe.each(["-", "1.", "- [ ]"])("every action at the start of a long list of `%s`", (mark) => {
  it.each(headsOf(mark))("does the work of a short one: %j", (head) => {
    const slow = ACTIONS.filter(({ name }) => !name.startsWith("drop")).flatMap((action) => {
      const [short, long] = [SHORT, LONG].map((items) => readsOf(action, head, mark, items));
      const perItem = (long.treeSteps - short.treeSteps) / (LONG - SHORT);
      const limit = stepsPerItem(action, head);
      const isKept = limit > 0 ? perItem <= limit : readsAsMuch(long, short);
      return isKept ? [] : [`${action.name}: ${perItem.toFixed(1)} steps, ${((long.linesRead - short.linesRead) / (LONG - SHORT)).toFixed(1)} lines for each item`];
    });
    expect(slow).toEqual([]);
  });
});

it("empties the first of many numbered items right under text for the work of a few", () => {
  const empties = ACTIONS.filter(({ name }) => ["Delete", "Backspace", "cut"].includes(name));
  const slow = empties.filter((action) => {
    const [short, long] = [SHORT, LONG].map((items) => readsOf(action, "text\n1. «b»", "2.", items));
    // The last items' numbers are longer.
    return !readsAsMuch({ ...long, charsRead: short.charsRead }, short);
  });
  expect(slow.map(({ name }) => name)).toEqual([]);
});
