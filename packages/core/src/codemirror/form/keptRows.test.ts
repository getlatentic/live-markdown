import { expect, it } from "vitest";

import { readForm } from "./formText";
import { keptRows } from "./keptRows";

const questions = (source: string) => readForm(source).map(({ question }) => question);

it.each([
  ["an answer that is typed", "A: 1\nB: 2", "A: 1\nB: 23", [0, 1]],
  ["a label that is typed", "A: 1\nB: 2", "A: 1\nBc: 2", [0, 1]],
  ["one put in above", "A: 1\nB: 2", "New: n\nA: 1\nB: 2", [-1, 0, 1]],
  ["one put in above, and an answer changed", "A: 1\nB: 2", "New: n\nA: 1\nB: 3", [-1, 0, 1]],
  ["one taken out above", "A: 1\nB: 2", "B: 2", [1]],
  ["two that change places", "A: 1\nB: 2", "B: 2\nA: 1", [1, 0]],
  ["two of the same name that change places", "A: 1\nA: 2", "A: 2\nA: 1", [1, 0]],
  ["two of the same name", "A: 1\nA: 2", "A: 1\nA: 2\nA: 3", [0, 1, -1]],
])("%s", (_name, before, after, kept) => expect(keptRows(questions(before), questions(after))).toEqual(kept));
