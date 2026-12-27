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

  // What the deletion makes of the lines after it stays: settling only
  // numbers them, and never escapes text the deletion made an item.
  it("leaves text the deletion makes an item as it is", () => {
    expect(pressing("1. a\n2. b«\n\ntext»\n3. c\n4. d", "Delete")).toBe("1. a\n2. b‸\n3. c\n4. d");
  });

  // `03.` would push the further line out of the item: the number takes
  // its own width instead.
  it("writes a number narrower than the list's where the list's would not fit", () => {
    expect(pressing("01. a\n2. b«\n3. c»\n4. d\n   more", "Backspace")).toBe("01. a\n2. b‸\n3. d\n   more");
    expect(pressing("01. a\n2. b‸\n3. c\n4. d\n   more", "Delete")).toBe("01. a\n2. b‸c\n3. d\n   more");
  });

  // `3. c` after paragraph text reads as more of it: numbered 1 it stays
  // an item.
  it("numbers the item it leaves under text", () => {
    expect(pressing("text«\n\n1. a\n»2. b\n3. c", "Backspace")).toBe("text‸b\n1. c");
  });

  // The selection ends on the empty line between loose items: the list
  // after it, now under the paragraph, starts at 1 to stay a list.
  it("numbers a loose list it leaves under text", () => {
    expect(pressing("p«\n\n1. a\n2. b\n»\n3. c\n4. d\n", "Backspace")).toBe("p‸\n1. c\n2. d\n");
  });

  // The line the selection ends in front of joins the text without its
  // marker: the list goes on from its next item, which takes the list's start.
  it("starts a list whose first items it took where the list started", () => {
    expect(pressing("- x«\n- y\n»1. a\n2. b", "Backspace")).toBe("- x‸a\n1. b");
    expect(pressing("# H«\n\n1. a\n»2. b\n3. c", "Backspace")).toBe("# H‸b\n1. c");
  });

  // Joined to the text above, the list after the empty line stands right
  // under it, and only a list starting at 1 can.
  it("numbers a list it leaves under text from 1", () => {
    expect(pressing("text\n‸\n3. b\n4. c", "Backspace")).toBe("text‸\n1. b\n2. c");
    expect(pressing("text‸\n\n3. b\n4. c", "Delete")).toBe("text‸\n1. b\n2. c");
  });

  // The lists the paragraph stood between join, wherever in it the
  // selection ends.
  it("numbers the lists a deleted paragraph stood between", () => {
    expect(pressing("1. a\n2. b\n\n«para\nmore»\n\n5. c\n6. d", "Backspace")).toBe("1. a\n2. b\n\n‸\n\n3. c\n4. d");
    expect(pressing("1. a\n2. b\n«\npara»\n\n5. c\n6. d", "Backspace")).toBe("1. a\n2. b\n‸\n\n3. c\n4. d");
    expect(pressing("1. a\n2. b\n\n«para»\n\n5. c\n6. d", "Backspace")).toBe("1. a\n2. b\n\n‸\n\n3. c\n4. d");
    expect(pressing("1. a\n2. b\n\nx‸\n\n5. c\n6. d", "Backspace")).toBe("1. a\n2. b\n\n‸\n\n3. c\n4. d");
    expect(pressing("1. a\n1. b\n\n«para»\n\n2. c\n2. d", "Backspace")).toBe("1. a\n1. b\n\n‸\n\n1. c\n1. d");
  });

  // The joining items take the way of the list they join, as its first
  // two items write it.
  it("numbers a list it joins to one written with one number as that one", () => {
    expect(pressing("1. a\n1. b\n1. c\n\n«text»\n\n1. x\n2. y\n3. z", "Backspace")).toBe("1. a\n1. b\n1. c\n\n‸\n\n1. x\n1. y\n1. z");
    expect(pressing("1. a\n1. b\n1. c\n\n«text»\n\n5. x\n6. y\n7. z", "Backspace")).toBe("1. a\n1. b\n1. c\n\n‸\n\n1. x\n1. y\n1. z");
  });

  // A deletion that takes the marker of an item holding code leaves the
  // code in the document's own container, where it may read otherwise. Every
  // line it does not take must read as before: else the key does nothing.
  describe("over the marker of an item that holds code", () => {
    it("keeps the marker over a selected item, so a fence under it stays inside it", () => {
      for (const [doc, after] of [
        ["«- a»\n  ```\n- b", "- ‸\n  ```\n- b"],
        ["«- a»\n  ```\n  x\n- b", "- ‸\n  ```\n  x\n- b"],
        ["> «- a»\n>   ```\n> - b", "> - ‸\n>   ```\n> - b"],
        ["«1. a»\n   ```\n2. b", "1. ‸\n   ```\n2. b"],
      ]) {
        for (const key of ["Backspace", "Delete"]) expect(pressing(doc, key), doc).toBe(after);
      }
    });

    it("keeps indented code in the item, right under its marker", () => {
      expect(pressing("«- a»\n\n      code\n- b", "Backspace")).toBe("- ‸\n      code\n- b");
    });

    it("keeps text in the item as text", () => {
      expect(pressing("«- a»\n      text\n  - b", "Backspace")).toBe("- ‸\n  text\n  - b");
    });

    it("keeps the item the code is in", () => {
      expect(pressing("«- a\n»  ```\n  x\n  ```\n- b", "Backspace")).toBe("‸- ```\n  x\n  ```\n- b");
      expect(pressing("- x\n- «a»\n  ```\n  x\n  ```\n- b", "Backspace")).toBe("- x\n- ‸\n  ```\n  x\n  ```\n- b");
    });
  });
});
