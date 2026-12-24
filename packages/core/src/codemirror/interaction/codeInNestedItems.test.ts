// @vitest-environment jsdom
/** Backspace joining lines of indented code in items and quotes whose markers
 *  share a line takes the container's indent and marks, and none of the code. */
import { expect, it } from "vitest";

import { pressing as after } from "../lineKeys/drive";

it.each([
  ["- >   - p\n  >\n  >           a\n‸  >           b", "- >   - p\n  >\n  >           a‸      b"],
  ["- -\tp\n\n        a\n‸        b", "- -\tp\n\n        a‸    b"],
])("%j gives %j", (before, joined) => {
  expect(after(before, "Backspace")).toBe(joined);
});
