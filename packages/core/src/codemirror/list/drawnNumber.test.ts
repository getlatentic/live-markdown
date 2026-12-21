// @vitest-environment jsdom
// An ordered item's number costs its distance from the nearest item already
// drawn, and drawing a whole list grows with its length.
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import { destroyEditors, makeEditor } from "../core/editorTestHarness";
import type { NodeLike } from "../core/paint";
import { drawnNumber } from "./bulletWidget";

afterEach(() => {
  vi.restoreAllMocks();
  destroyEditors();
});

function itemsOf(state: EditorState): NodeLike[] {
  const items: NodeLike[] = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name === "ListItem") items.push(node.node as unknown as NodeLike);
    },
  });
  return items;
}

/** Counts the steps between siblings that `draw` makes. */
function stepsOf(items: NodeLike[], draw: () => void): number {
  let steps = 0;
  const prototypes = new Set<object>();
  for (const node of items.slice(0, 2)) {
    prototypes.add(Object.getPrototypeOf(node));
    prototypes.add(Object.getPrototypeOf(node.parent));
  }
  for (const prototype of prototypes) {
    for (const direction of ["nextSibling", "prevSibling"]) {
      const getter = Object.getOwnPropertyDescriptor(prototype, direction)?.get;
      if (!getter) continue;
      const spy = vi.spyOn(prototype as Record<string, unknown>, direction, "get") as unknown as {
        mockImplementation: (implementation: (this: unknown) => unknown) => void;
      };
      spy.mockImplementation(function (this: unknown) {
        steps += 1;
        return getter.call(this);
      });
    }
  }
  draw();
  vi.restoreAllMocks();
  return steps;
}

const list = (length: number, mark = (i: number) => `${i + 1}.`) =>
  Array.from({ length }, (_, i) => `${mark(i)} item ${i}`).join("\n");

describe("the number an ordered item draws", () => {
  it("counts by position from the first item's number", () => {
    const state = makeEditor("5. a\n5. b\n5. c").state;
    expect(itemsOf(state).map((item) => drawnNumber(state, item))).toEqual(["5.", "6.", "7."]);
    const ones = makeEditor("1. a\n1. b\n1. c").state;
    expect(itemsOf(ones).map((item) => drawnNumber(ones, item))).toEqual(["1.", "2.", "3."]);
  });

  it("keeps the delimiter its list writes", () => {
    const state = makeEditor("1) a\n1) b").state;
    expect(itemsOf(state).map((item) => drawnNumber(state, item))).toEqual(["1)", "2)"]);
  });

  it("counts a quoted list past the quote marks between its items", () => {
    const state = makeEditor("> 3. a\n> 3. b\n> 3. c").state;
    expect(itemsOf(state).map((item) => drawnNumber(state, item))).toEqual(["3.", "4.", "5."]);
  });

  it("counts each list on its own", () => {
    const state = makeEditor("1. a\n   1. b\n   1. c\n1. d").state;
    expect(itemsOf(state).map((item) => drawnNumber(state, item))).toEqual(["1.", "1.", "2.", "2."]);
  });
});

describe("the cost of a drawn number", () => {
  const LENGTH = 2000;

  it("costs the steps to the nearest item already drawn", () => {
    const state = makeEditor(list(LENGTH)).state;
    const items = itemsOf(state);
    expect(stepsOf(items, () => drawnNumber(state, items[0]))).toBeLessThanOrEqual(1);
    expect(stepsOf(items, () => drawnNumber(state, items[40]))).toBeLessThanOrEqual(41);
    expect(stepsOf(items, () => drawnNumber(state, items[41]))).toBeLessThanOrEqual(1);
    expect(stepsOf(items, () => drawnNumber(state, items[20]))).toBeLessThanOrEqual(1);
  });

  it("grows with the list's length when the whole list is drawn", () => {
    const costOfAll = (length: number) => {
      const state = makeEditor(list(length)).state;
      const items = itemsOf(state);
      return stepsOf(items, () => items.forEach((item) => drawnNumber(state, item)));
    };
    expect(costOfAll(LENGTH)).toBeLessThan(4 * LENGTH);
    expect(costOfAll(2 * LENGTH)).toBeLessThan(2.5 * costOfAll(LENGTH));
  });
});
