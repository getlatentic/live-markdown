// @vitest-environment jsdom
/** The quote button on an item: the lines in it go with its marker. */

import { describe, expect, it } from "vitest";

import { marked, mount, unmount } from "../lineKeys/drive";
import { toggleBlockquote } from "./quoteCommand";

function toggled(before: string, times: number): string {
  const view = mount(before);
  try {
    for (let i = 0; i < times; i++) toggleBlockquote(view);
    return marked(view);
  } finally {
    unmount(view);
  }
}

const CASES: [name: string, plain: string, quoted: string][] = [
  ["an item under it", "- ‸a\n  - b\n- c", "> - ‸a\n>   - b\n- c"],
  ["a long number", "10. ‸a\n    - b\n      - c", "> 10. ‸a\n>     - b\n>       - c"],
  ["all of it selected", "10. «a\n    - b\n      - c»", "> 10. «a\n>     - b\n>       - c»"],
  ["an item in an item", "- p\n  - ‸a\n    - b\n  - c", "- p\n  > - ‸a\n  >   - b\n  - c"],
  ["a paragraph and code", "- ‸a\n\n  p\n\n      code", "> - ‸a\n>\n>   p\n>\n>       code"],
  ["a fence", "- ‸a\n  ```\n  x\n\n  ```", "> - ‸a\n>   ```\n>   x\n>\n>   ```"],
  ["text without the indent", "- ‸a\nb", "> - ‸a\nb"],
  ["text without the indent, in an item", "- p\n  - ‸a\nc", "- p\n  > - ‸a\nc"],
  ["an empty line of code", "- ‸a\n  ```\n  x\n      \n  ```", "> - ‸a\n>   ```\n>   x\n>       \n>   ```"],
  ["a tab in a fence", "- ‸a\n  ```\n  \tgcc\n  \t\n  ```", "> - ‸a\n>   ```\n>   \tgcc\n>   \t\n>   ```"],
  ["a quote in it", "- ‸a\n  > q", "> - ‸a\n>   > q"],
  ["text alone", "‸a\nb", "> ‸a\nb"],
];

describe("the quote button", () => {
  it.each(CASES)("puts one around %s", (_name, plain, quoted) => {
    expect(toggled(plain, 1)).toBe(quoted);
  });

  it.each(CASES)("takes it off %s", (_name, plain, quoted) => {
    expect(toggled(quoted, 1)).toBe(plain);
  });

  it.each([
    ["  > - ‸a\n  >\n  >       code", "- ‸a\n\n      code"],
    ["  > - ‸a\n  >   - b", "- ‸a\n  - b"],
    [" > 1. ‸a\n >\n >    ```\n >    x\n >    ```", "1. ‸a\n\n   ```\n   x\n   ```"],
    ["- p\n\n   > - ‸a\n   >\n   >       code", "- p\n\n  - ‸a\n\n        code"],
  ])("takes the spaces in front of the quote with it: %j", (before, after) => {
    expect(toggled(before, 1)).toBe(after);
  });

  it.each([
    ["in an item in another quote", "> - a\n>   > ‸b", "> - a\n>   ‸b"],
    ["in a quote of its own", "> - f\n>   - g\n>     > ‸h", "> - f\n>   - g\n>     ‸h"],
    ["further down in an item", "> - a\n>\n>   ‸b", "- a\n\n  ‸b"],
    ["under text that stays", "> a\n> ‸b\n> c", "> a\n\n‸b\n> c"],
    ["of several lines", "> «a\n> b»", "«a\nb»"],
    ["of several paragraphs", "> «a\n>\n> b»", "«a\n\nb»"],
    ["with no text", "> «\n>»", "«\n»"],
    ["in an item two quotes deep", "> - x\n>\n>   > - z\n>   >   ‸w", "> - x\n>\n>   - z\n>     ‸w"],
    ["indented further than the line above", "> a\n>     ‸b", "> a\n\n‸b"],
    ["that looks like an item", "> a\n>     ‸- b", "> a\n\n‸\\- b"],
    ["indented in a quote in an item", "- a\n\n  > b\n  >     ‸c", "- a\n\n  > b\n\n  ‸c"],
  ])("takes text %s out of the quote around it", (_name, before, after) => {
    expect(toggled(before, 1)).toBe(after);
  });

  it.each([
    ["- ‸a\n\t- b", "> - ‸a\n>     - b"],
    [" - ‸a\n\tc", " > - ‸a\n >    c"],
    ["  - ‸a\n\n\t- b", "  > - ‸a\n  >\n  >   - b"],
    ["> - ‸a\n>\n>\t\tb", "- ‸a\n\n      b"],
  ])("keeps the columns of a tab: %j", (before, after) => {
    expect(toggled(before, 1)).toBe(after);
  });
});
