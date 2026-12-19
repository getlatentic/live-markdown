// @vitest-environment jsdom
// Enter on a line of code: the new line is more of the same code block.
import { describe, expect, it } from "vitest";

import { pressing } from "./drive";

describe("Enter in indented code starts the new line at the code's indent", () => {
  it.each([
    ["at the margin", "    code‸", "    code\n    ‸"],
    ["further in than the block", "      code‸", "      code\n      ‸"],
    ["in a list item", "- g\n\n      code‸", "- g\n\n      code\n      ‸"],
    ["in a nested item", "- a\n  - g\n\n        code‸", "- a\n  - g\n\n        code\n        ‸"],
    ["in an ordered item", "1. g\n\n       code‸", "1. g\n\n       code\n       ‸"],
    ["in a quote", ">     code‸", ">     code\n>     ‸"],
    ["in a quoted item", "> - g\n>\n>       code‸", "> - g\n>\n>       code\n>       ‸"],
  ])("%s", (_name, doc, entered) => {
    expect(pressing(doc, "Enter")).toBe(entered);
  });

  it("splits the line inside the code, keeping the text after the caret", () => {
    expect(pressing("- g\n\n      co‸de", "Enter")).toBe("- g\n\n      co\n      ‸de");
    expect(pressing("- g\n\n      a‸  b", "Enter")).toBe("- g\n\n      a\n      ‸  b");
  });

  it("replaces a selection inside the code", () => {
    expect(pressing("- g\n\n      c«od»e", "Enter")).toBe("- g\n\n      c\n      ‸e");
  });
});

describe("Enter in fenced code", () => {
  it.each([
    ["in a list item", "- g\n\n  ```\n  co‸de\n  ```", "- g\n\n  ```\n  co\n  ‸de\n  ```"],
    ["indented inside the fence", "- g\n\n  ```\n    co‸de\n  ```", "- g\n\n  ```\n    co\n    ‸de\n  ```"],
    ["in a quote", "> ```\n> co‸de\n> ```", "> ```\n> co\n> ‸de\n> ```"],
    ["in a quoted list item", "> - g\n>\n>   ```\n>   co‸de\n>   ```", "> - g\n>\n>   ```\n>   co\n>   ‸de\n>   ```"],
  ])("keeps the line's indent %s", (_name, doc, entered) => {
    expect(pressing(doc, "Enter")).toBe(entered);
  });

  it("on the empty last line leaves the block (§12.6)", () => {
    expect(pressing("```\ncode\n‸\n```\nafter", "Enter")).toBe("```\ncode\n```\n‸after");
  });
});

describe("Enter in the indent of a line of indented code", () => {
  it.each([
    ["with the caret in it", "p\n\n  ‸  code", "p\n\n    \n    ‸code"],
    ["with part of it selected", "p\n\n  «  »code", "p\n\n  \n    ‸code"],
    ["with it and some code selected", "p\n\n  «  co»de", "p\n\n  \n    ‸de"],
  ])("keeps the code indented %s", (_name, doc, entered) => {
    expect(pressing(doc, "Enter")).toBe(entered);
  });
});
