// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { pressing } from "./drive";

const enter = (doc: string): string => pressing(doc, "Enter");

describe("Enter in an item whose text is a quote", () => {
  it.each([
    ["a bullet", "- > q‸", "- > q\n  > ‸"],
    ["a number", "1. > q‸", "1. > q\n   > ‸"],
    ["a line of a quote after the item's text", "- a\n  > q‸", "- a\n  > q\n  > ‸"],
    ["a nested item", "- a\n  - > q‸", "- a\n  - > q\n    > ‸"],
    ["an item in a quote", "> - > q‸", "> - > q\n>   > ‸"],
    ["a quote in a quote", "- > > q‸", "- > > q\n  > > ‸"],
    ["a quote after a tab", "- >\tq‸", "- >\tq\n  > ‸"],
  ])("continues the quote inside the item: %s", (_name, doc, entered) => {
    expect(enter(doc)).toBe(entered);
  });

  it("keeps both halves in the quote when the caret is inside its text", () => {
    expect(enter("- > a‸b")).toBe("- > a\n  > ‸b");
    expect(enter("- > ‸q")).toBe("- >\n  > ‸q");
    expect(enter("- > one «two» three")).toBe("- > one\n  > ‸three");
  });

  it("starts no item, so the numbers and the items below stay", () => {
    expect(enter("1. > a‸\n2. b")).toBe("1. > a\n   > ‸\n2. b");
    expect(enter("- > q‸\n- b")).toBe("- > q\n  > ‸\n- b");
  });

  it("leaves the rules of plain quotes, items and tasks as they are", () => {
    expect(enter("> q‸")).toBe("> q\n> ‸");
    expect(enter("> - q‸")).toBe("> - q\n> - ‸");
    expect(enter("- > - a‸")).toBe("- > - a\n  > - ‸");
    expect(enter("- [ ] > q‸")).toBe("- [ ] > q\n- [ ] ‸");
  });
});

describe("Enter on an empty line of a quote in an item", () => {
  it.each([
    ["the item's own line", "- > ‸", "- ‸"],
    ["a number's own line", "1. > ‸\n2. b", "1. ‸\n2. b"],
    ["a further line", "- > q\n  > ‸", "- > q\n  ‸"],
    ["a quote in a quote", "- > > ‸", "- > ‸"],
  ])("leaves the quote: %s", (_name, doc, left) => {
    expect(enter(doc)).toBe(left);
  });

  it("leaves the item on the next Enter, as an empty item does", () => {
    expect(pressing("- > ‸", "Enter", "Enter")).toBe("‸");
  });

  it("leaves a plain quote's empty line as it is", () => {
    expect(enter("> q\n> ‸")).toBe("> q\n>\n> ‸");
  });
});
