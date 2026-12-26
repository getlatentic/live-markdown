// @vitest-environment jsdom
// The number an ordered item takes when Tab moves a selection of items under
// the item before them (docs/structure-core.md, Numbers): a list counts on or
// repeats as its first two items say. Items that land beside an item already
// in the list follow that list; one item does not say it repeats, so they count on.
import { describe, expect, it } from "vitest";

import { pressing } from "./../lineKeys/drive";

const tab = (doc: string) => pressing(doc, "Tab");

describe("Tab on a selection landing beside items of a list that counts on", () => {
  it("numbers the moved items on from the list, whatever they were", () => {
    expect(tab("1. a\n   1. x\n   2. y\n1. «b\n1. c»")).toBe("1. a\n   1. x\n   2. y\n   3. «b\n   4. c»");
    expect(tab("1. a\n   1. x\n   2. y\n1. «b\n2. c»")).toBe("1. a\n   1. x\n   2. y\n   3. «b\n   4. c»");
  });

  it("numbers on from a start other than 1", () => {
    expect(tab("1. a\n\n   5. x\n   6. y\n1. «b\n1. c»")).toBe("1. a\n\n   5. x\n   6. y\n   7. «b\n   8. c»");
  });

  it("numbers on with `)` delimiters", () => {
    expect(tab("1) a\n   1) x\n   2) y\n1) «b\n1) c»")).toBe("1) a\n   1) x\n   2) y\n   3) «b\n   4) c»");
  });

  it("numbers on inside a quote", () => {
    expect(tab("> 1. a\n>    1. x\n>    2. y\n> 1. «b\n> 1. c»")).toBe("> 1. a\n>    1. x\n>    2. y\n>    3. «b\n>    4. c»");
  });

  it("leaves the items after the selection as they were", () => {
    expect(tab("1. a\n   1. x\n   2. y\n1. «b\n1. c»\n1. d")).toBe("1. a\n   1. x\n   2. y\n   3. «b\n   4. c»\n1. d");
  });
});

describe("Tab on a selection landing beside items of a list that repeats", () => {
  it("repeats the number for the moved items, whatever they were", () => {
    expect(tab("1. a\n   1. x\n   1. y\n1. «b\n2. c»")).toBe("1. a\n   1. x\n   1. y\n   1. «b\n   1. c»");
    expect(tab("1. a\n\n   3. x\n   3. y\n1. «b\n2. c»")).toBe("1. a\n\n   3. x\n   3. y\n   3. «b\n   3. c»");
  });

  it("repeats with `)` delimiters and inside a quote", () => {
    expect(tab("1) a\n   1) x\n   1) y\n1) «b\n2) c»")).toBe("1) a\n   1) x\n   1) y\n   1) «b\n   1) c»");
    expect(tab("> 1. a\n>    1. x\n>    1. y\n> 1. «b\n> 2. c»")).toBe("> 1. a\n>    1. x\n>    1. y\n>    1. «b\n>    1. c»");
  });
});

describe("Tab on a selection landing beside the one item of a list", () => {
  // One item does not say that its list repeats, so the moved items count on
  // from it, as Shift-Tab numbers items that land beside one.
  it("counts on, whatever the moved items were", () => {
    expect(tab("1. a\n   1. x\n1. «b\n1. c»")).toBe("1. a\n   1. x\n   2. «b\n   3. c»");
    expect(tab("1. a\n   1. x\n2. «b\n3. c»")).toBe("1. a\n   1. x\n   2. «b\n   3. c»");
    expect(tab("1) a\n   1) x\n1) «b\n1) c»")).toBe("1) a\n   1) x\n   2) «b\n   3) c»");
    expect(tab("1. a\n\n   4. x\n1. «b\n1. c»")).toBe("1. a\n\n   4. x\n   5. «b\n   6. c»");
    expect(tab("> 1. a\n>    1. x\n> 1. «b\n> 1. c»")).toBe("> 1. a\n>    1. x\n>    2. «b\n>    3. c»");
  });

  it("repeats where no item stands beside them, as the moved items did", () => {
    expect(tab("1. a\n1. «b\n1. c»")).toBe("1. a\n   1. «b\n   1. c»");
    expect(tab("1. a\n2. «b\n3. c»")).toBe("1. a\n   1. «b\n   2. c»");
  });
});

describe("Tab with the caret on one item", () => {
  it("numbers it as before", () => {
    expect(tab("1. a\n   1. x\n   2. y\n1. ‸b")).toBe("1. a\n   1. x\n   2. y\n   3. ‸b");
    expect(tab("1. a\n   1. x\n   1. y\n1. ‸b")).toBe("1. a\n   1. x\n   1. y\n   1. ‸b");
    expect(tab("1. a\n   1. x\n1. ‸b")).toBe("1. a\n   1. x\n   2. ‸b");
    expect(tab("1. a\n1. ‸b\n1. c")).toBe("1. a\n   1. ‸b\n1. c");
  });
});
