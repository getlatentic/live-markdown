import { expect, it } from "vitest";

import { withoutPrefix } from "./linePrefix";

it.each([
  ["  a", "  ", "a"],
  ["> 5", "  ", "> 5"],
  [" > 5", "  ", "> 5"],
  [">> 5", "> ", "> 5"],
  [">a", "> ", "a"],
  ["a", "> ", "a"],
  [">", "> ", ""],
  ["  >   a", "  > ", "  a"],
  ["", "  ", ""],
])("%j without the prefix %j is %j", (line, prefix, text) => {
  expect(withoutPrefix(line, prefix)).toBe(text);
});
