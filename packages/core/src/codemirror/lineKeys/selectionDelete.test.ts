// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { pressing } from "./drive";

describe("Backspace or Delete over a selection across ordered items", () => {
  // The items after it count on from the item the selection leaves, as
  // they do when Delete joins two items without one.
  it("numbers the items after it", () => {
    expect(pressing("1. a\n2. «b\n3. c»\n4. d", "Backspace")).toBe("1. a\n2. ‸\n3. d");
    expect(pressing("1. a\n2. «b\n3. c»\n4. d", "Delete")).toBe("1. a\n2. ‸\n3. d");
    expect(pressing("> 1. a«\n> 2. b\n> 3. »c\n> 4. d", "Backspace")).toBe("> 1. a‸c\n> 2. d");
  });

  it("leaves a deletion inside one line as it is", () => {
    expect(pressing("1. a«b»\n2. c", "Backspace")).toBe("1. a‸\n2. c");
  });

  it("leaves lines outside lists as they are", () => {
    expect(pressing("a«b\nc»d\n\n3. x", "Backspace")).toBe("a‸d\n\n3. x");
  });

  // The list's first item says how it writes its numbers; an item that
  // keeps its number keeps how it is written.
  it("writes the numbers as the list's first item does", () => {
    expect(pressing("1. a\n2. b«\n3. c»\n04. d\n5. e", "Backspace")).toBe("1. a\n2. b‸\n3. d\n4. e");
  });
});
