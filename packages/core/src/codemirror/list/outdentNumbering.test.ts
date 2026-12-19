// @vitest-environment jsdom
// The number an ordered item takes when Shift-Tab, or Enter on an empty
// sub-item, moves it out a level, run through the editor's own bindings.
import { describe, expect, it } from "vitest";

import { marked, mount, press, unmount } from "../lineKeys/drive";

function outdented(doc: string, key = "Shift-Tab"): string {
  const view = mount(doc);
  try {
    press(view, key === "Enter" ? "Enter" : { key: "Tab", shift: true });
    return marked(view);
  } finally {
    unmount(view);
  }
}

describe("an outdented ordered item", () => {
  it("takes its number with the leading zeros its list writes", () => {
    expect(outdented("007. a\n     1. ‸b\n008. c")).toBe("007. a\n008. ‸b\n009. c");
  });

  // The list it joins writes no zeros: the zeros of the list it leaves go.
  it("takes its own width where its further lines keep it from the list's", () => {
    expect(outdented("007. a\n     1. ‸b\n        more\n008. c")).toBe("007. a\n8. ‸b\n   more\n009. c");
  });

  it("takes the width of the list it joins", () => {
    expect(outdented("1. a\n   01. ‸b\n2. c\n3. d")).toBe("1. a\n2. ‸b\n3. c\n4. d");
  });

  it("takes its number in a quoted list", () => {
    expect(outdented("> 1. a\n>    1. ‸b\n> 2. c")).toBe("> 1. a\n> 2. ‸b\n> 3. c");
  });

  it("takes its number where items are written further in than their list", () => {
    expect(outdented(" 1. a\n    1. ‸b")).toBe(" 1. a\n 2. ‸b");
    expect(outdented(">  1. a\n>     1. ‸b")).toBe(">  1. a\n>  2. ‸b");
    // `9. c` is an item nested in `1. c` in the editor's dialect
    // (`ItemsInLists`) and a further line of it on GitHub: either way it
    // moves with the item.
    expect(outdented("* b\n  «1. c\n     9. c»")).toBe("* b\n«1. c\n   9. c»");
  });

  it("takes the number after the item it lands under", () => {
    expect(outdented("1. one\n2. two\n   1. ‸three")).toBe("1. one\n2. two\n3. ‸three");
    expect(outdented("1) one\n   1) ‸two")).toBe("1) one\n2) ‸two");
  });

  it("takes it from Enter on an empty sub-item too", () => {
    expect(outdented("1. one\n   1. ‸", "Enter")).toBe("1. one\n2. ‸");
    expect(outdented("> 1. one\n>    1. ‸", "Enter")).toBe("> 1. one\n> 2. ‸");
    expect(outdented("> - one\n>   - ‸", "Enter")).toBe("> - one\n> - ‸");
    expect(outdented("> - one\n>\t- ‸", "Enter")).toBe("> - one\n> - ‸");
    expect(outdented("> - one\n>\t- [ ] ‸", "Enter")).toBe("> - one\n> - [ ] ‸");
    expect(outdented("- one\n\t- ‸two")).toBe("- one\n- ‸two");
  });

  it("moves the items below it up when they would repeat a number", () => {
    expect(outdented("1. a\n   1. ‸b\n2. c\n3. d")).toBe("1. a\n2. ‸b\n3. c\n4. d");
    expect(outdented("1. a\n   1. ‸b\n5. c")).toBe("1. a\n2. ‸b\n5. c");
  });

  it("keeps a widening number's caret and text", () => {
    const nine = Array.from({ length: 9 }, (_, i) => `${i + 1}. i`).join("\n");
    expect(outdented(`${nine}\n   1. wo‸rd`)).toBe(`${nine}\n10. wo‸rd`);
  });

  it("keeps its number where it starts a list of its own", () => {
    expect(outdented("1. one\n   1) ‸two")).toBe("1. one\n1) ‸two");
    expect(outdented("- one\n\n  4. ‸two")).toBe("- one\n\n4. ‸two");
    expect(outdented("- one\n   1. «two\n1. word»")).toBe("- one\n1. «two\n2. word»");
  });

  it("keeps the number of a child that stays under its outdented parent", () => {
    expect(outdented("1. a\n   1. «b\n      1. c»")).toBe("1. a\n2. «b\n   1. c»");
  });

  it("lands under the item whose text lines stand above it", () => {
    expect(outdented("1. one\n   more\n   1. ‸two")).toBe("1. one\n   more\n2. ‸two");
    expect(outdented("1. one\n\n   para\n\n   1. ‸two")).toBe("1. one\n\n   para\n\n2. ‸two");
    expect(outdented("1. a\n   1. b\n      more\n      1. ‸c")).toBe("1. a\n   1. b\n      more\n   2. ‸c");
  });

  it("moves its further lines where its number grows a digit", () => {
    expect(outdented("9. a\n   1. «b\n      1. c»")).toBe("9. a\n10. «b\n    1. c»");
    expect(outdented("8. a\n   1. ‸b\n9. c\n   1. d")).toBe("8. a\n9. ‸b\n10. c\n    1. d");
    expect(outdented("99. a\n    1. ‸b\n\t- c")).toBe("99. a\n100. ‸b\n     - c");
    expect(outdented("9. a\n   1. ‸b\n   ```\n   \tx\n   ```")).toBe("9. a\n10. ‸b\n    ```\n    \tx\n    ```");
  });

  it("keeps its number where a tab follows the marker and the width would change", () => {
    expect(outdented("8. a\n   1. ‸b\n9. \tc")).toBe("8. a\n9. ‸b\n9. \tc");
  });

  it("changes the width of a number on a line of its own", () => {
    expect(outdented("8. a\n   1. ‸b\n9. c")).toBe("8. a\n9. ‸b\n10. c");
  });

  it("keeps its number where the next one would not be a list item", () => {
    expect(outdented("999999999. a\n   1. ‸b")).toBe("999999999. a\n1. ‸b");
  });

  it("leaves the number of a selected line that does not move", () => {
    expect(outdented("1. x\n5. «a\n   1. b»")).toBe("1. x\n5. «a\n6. b»");
  });

  it("lands under an item with a fenced block in it", () => {
    expect(outdented("- a\n  - b\n\n    ```\n    - x\n    ```\n    - ‸c")).toBe("- a\n  - b\n\n    ```\n    - x\n    ```\n  - ‸c");
  });

  it("moves a selected line of code that looks like an item with its block", () => {
    expect(outdented("- a\n  - «b\n\n    ```\n    - x\n    ```»")).toBe("- a\n- «b\n\n  ```\n  - x\n  ```»");
  });

  it("keeps a caret in the number at the number's end", () => {
    expect(outdented("1. a\n   1‸0. b")).toBe("1. a\n2‸. b");
  });

  it("gives an item in a list numbered all 1. the number 1", () => {
    const ones = "1. x\n".repeat(3);
    expect(outdented(`${ones}   1. ‸b\n${ones.trimEnd()}`)).toBe(`${ones}1. ‸b\n${ones.trimEnd()}`);
    expect(outdented("1. a\n   3. ‸b\n1. c")).toBe("1. a\n1. ‸b\n1. c");
  });

  it("numbers a moved run as it numbers one item", () => {
    expect(outdented("1. a\n   1. «b\n   2. c»\n2. d")).toBe("1. a\n2. «b\n3. c»\n4. d");
  });

  // What stood in the parent after the item moves in under its text.
  it("pads a narrower number where the next line would join the item", () => {
    expect(outdented("1. a\n   10. ‸b\n\n   text")).toBe("1. a\n2.  ‸b\n\n    text");
    expect(outdented("1. a\n   10. ‸b\n3. c")).toBe("1. a\n2. ‸b\n3. c");
  });

  it("counts on where the numbers stop repeating above the item", () => {
    expect(outdented("1. a\n1. b\n2. c\n   1. ‸d\n3. e")).toBe("1. a\n1. b\n2. c\n3. ‸d\n4. e");
    expect(outdented("3. a\n3. b\n4. c\n   1. ‸x\n5. d")).toBe("3. a\n3. b\n4. c\n5. ‸x\n6. d");
    expect(outdented("1. a\n1. b\n5. c\n   1. ‸x\n1. d")).toBe("1. a\n1. b\n5. c\n6. ‸x\n1. d");
  });
});

describe("the items an outdented item leaves behind", () => {
  // They follow it at its old column, so they begin a list under it, which
  // starts where theirs did: a list past 1 under text is text on GitHub.
  it("number from their list's start", () => {
    expect(outdented("1. a\n   1. ‸b\n   2. c\n2. d")).toBe("1. a\n2. ‸b\n   1. c\n3. d");
    expect(outdented("1. a\n   1. x\n   2. ‸b\n   3. c")).toBe("1. a\n   1. x\n2. ‸b\n   1. c");
    expect(outdented("1. a\n   1. b\n      1. ‸c\n         more\n      2. d\n   2. e\n2. f")).toBe(
      "1. a\n   1. b\n   2. ‸c\n      more\n      1. d\n   3. e\n2. f",
    );
  });
});

describe("the items an outdented item with a sub-list leaves behind", () => {
  // They stand where its sub-list now does, so they join it when they are
  // of its kind, and begin a list of their own when they are not.
  it("count on from its sub-list", () => {
    expect(outdented("1. a\n   1. ‸b\n      1. x\n   2. c")).toBe("1. a\n2. ‸b\n   1. x\n   2. c");
    expect(outdented("1. a\n   1. ‸b\n      1. x\n      2. y\n   2. c\n   3. d")).toBe("1. a\n2. ‸b\n   1. x\n   2. y\n   3. c\n   4. d");
    expect(outdented("> 1. a\n>    1. ‸b\n>       1. x\n>    2. c")).toBe("> 1. a\n> 2. ‸b\n>    1. x\n>    2. c");
  });

  it("repeat the number of a sub-list that repeats", () => {
    expect(outdented("1. a\n   1. ‸b\n      1. s\n      1. t\n   2. c\n   3. d")).toBe("1. a\n2. ‸b\n   1. s\n   1. t\n   1. c\n   1. d");
    expect(outdented("- a\n  1. ‸b\n     3. s\n     3. t\n  2. c\n  3. d")).toBe("- a\n1. ‸b\n   3. s\n   3. t\n   3. c\n   3. d");
  });

  it("number from their list's start beside a sub-list of another kind", () => {
    expect(outdented("1. a\n   1. ‸b\n      - x\n   2. c")).toBe("1. a\n2. ‸b\n   - x\n   1. c");
    expect(outdented("1. a\n   1. ‸b\n      1) x\n   2. c")).toBe("1. a\n2. ‸b\n   1) x\n   1. c");
  });
});

describe("the items an outdented item's wider marker would stand left of", () => {
  // They move in to its text and stay a level under it, as they do under a
  // parent of any width, numbered as the items an outdent leaves behind.
  it("stay a level under it", () => {
    expect(outdented("- a\n  1. ‸b\n     5. x\n  2. c\n  3. d")).toBe("- a\n1. ‸b\n   5. x\n   6. c\n   7. d");
    expect(outdented("- x\n  1. a\n  1. b\n  1. ‸y\n  1. c")).toBe("- x\n  1. a\n  1. b\n1. ‸y\n   1. c");
    expect(outdented("- x\n  1. a\n  2. ‸y\n  3. c\n     more\n  4. d")).toBe("- x\n  1. a\n2. ‸y\n   1. c\n      more\n   2. d");
    expect(outdented("> - x\n>   1. a\n>   2. ‸y\n>   3. c")).toBe("> - x\n>   1. a\n> 2. ‸y\n>    1. c");
  });

  it("stay a level under it when Enter on an empty item moves it", () => {
    expect(outdented("- x\n  1. a\n  1. ‸\n  1. c", "Enter")).toBe("- x\n  1. a\n1. ‸\n   1. c");
  });

  it("with the list going on, leave the list after them counting on", () => {
    expect(outdented("9. a\n   1. x\n   10. ‸b\n   11. c\n10. d")).toBe("9. a\n   1. x\n10. ‸b\n    1. c\n11. d");
  });

  it("move themselves where the selection takes them too", () => {
    expect(outdented("- x\n  1. a\n  2. «y\n  3. c»\n  4. d")).toBe("- x\n  1. a\n2. «y\n3. c»\n   1. d");
  });
});

describe("the items after an outdented item whose text stands at their markers", () => {
  // The controls: a marker no wider than the parent's leaves them in place.
  it("stay where they are", () => {
    expect(outdented("- x\n  - a\n  - ‸y\n  - c")).toBe("- x\n  - a\n- ‸y\n  - c");
    expect(outdented("1. x\n   1. a\n   2. ‸y\n   3. c")).toBe("1. x\n   1. a\n2. ‸y\n   1. c");
  });
});

describe("the items after an outdented item that had no parent", () => {
  // Its level stays, so they stay its siblings.
  it("stay its siblings", () => {
    expect(outdented("  1. a\n  2. ‸y\n  3. c\n  4. d")).toBe("  1. a\n2. ‸y\n  3. c\n  4. d");
    expect(outdented("  1. a\n  2. ‸\n  3. c\n  4. d", "Enter")).toBe("  1. a\n2. ‸\n  3. c\n  4. d");
    expect(outdented("> 1. a\n>  2. ‸y\n>  3. c")).toBe("> 1. a\n> 2. ‸y\n>  3. c");
  });
});

describe("an empty item after an outdented item with a wider marker", () => {
  // Under the moved item's text GitHub would read it as more of that text.
  it("stays its sibling", () => {
    expect(outdented("- x\n  1. a\n  2. ‸y\n  3.\n  4. d")).toBe("- x\n  1. a\n2. ‸y\n  3.\n  4. d");
  });
});

describe("an ordered list after the list an outdented item leaves", () => {
  // It now follows the moved item in its list, so it counts on from it.
  it("counts on from the moved item", () => {
    expect(outdented("- x\n  1. a\n  2. ‸y\n  3. c\n4. z\n5. w")).toBe("- x\n  1. a\n2. ‸y\n   1. c\n3. z\n4. w");
    expect(outdented("- x\n  1. a\n  2. ‸y\n4. z")).toBe("- x\n  1. a\n2. ‸y\n3. z");
    expect(outdented("- x\n  1. a\n  2. ‸\n  3. c\n4. z", "Enter")).toBe("- x\n  1. a\n2. ‸\n   1. c\n3. z");
    expect(outdented("> - x\n>   1. a\n>   2. ‸y\n> 4. z")).toBe("> - x\n>   1. a\n> 2. ‸y\n> 3. z");
  });

  it("keeps its numbers where it does not follow the moved item", () => {
    expect(outdented("- x\n  1. a\n  2. ‸y\n4) z")).toBe("- x\n  1. a\n2. ‸y\n4) z");
    expect(outdented("- x\n  1. a\n  2. ‸y\n- q\n\n4. z")).toBe("- x\n  1. a\n2. ‸y\n- q\n\n4. z");
  });

  it("keeps repeating where its numbers are no higher than the moved item's", () => {
    expect(outdented("- x\n  1. a\n  2. ‸y\n1. z\n1. w\n2. v")).toBe("- x\n  1. a\n2. ‸y\n2. z\n2. w\n3. v");
    expect(outdented("- x\n  1. a\n  2. ‸y\n2. z\n2. w")).toBe("- x\n  1. a\n2. ‸y\n2. z\n2. w");
    expect(outdented("- x\n  1. a\n  2. ‸\n1. z\n1. w", "Enter")).toBe("- x\n  1. a\n2. ‸\n2. z\n2. w");
  });

  it("keeps a repeated number", () => {
    expect(outdented("- x\n  1. a\n  1. ‸y\n7. z\n7. w")).toBe("- x\n  1. a\n1. ‸y\n1. z\n1. w");
  });
});

describe("the items kept under an outdented item, and a list it comes to follow", () => {
  // Each keeps its relation to the item before it: counted on, or repeated.
  it("keep their relation to the item before them", () => {
    expect(outdented("- x\n  1. ‸y\n  5. c\n  5. d\n  6. e")).toBe("- x\n1. ‸y\n   1. c\n   1. d\n   2. e");
    expect(outdented("- x\n  1. a\n  1. ‸\n  5. c\n  5. d\n  6. e", "Enter")).toBe("- x\n  1. a\n1. ‸\n   1. c\n   1. d\n   2. e");
    expect(outdented("- x\n  1. a\n  2. ‸y\n5. z\n5. w\n6. v")).toBe("- x\n  1. a\n2. ‸y\n2. z\n2. w\n3. v");
    expect(outdented("- x\n  1. «y\n  2. c»\n4. z\n4. w\n5. v")).toBe("- x\n1. «y\n2. c»\n3. z\n3. w\n4. v");
  });
});

describe("what stands in the parent after an outdented item with a wider marker", () => {
  // As under a parent of any width, it becomes the moved item's.
  it("stays under the moved item", () => {
    expect(outdented("- x\n  1. ‸y\n  - c")).toBe("- x\n1. ‸y\n   - c");
    expect(outdented("- x\n  1. ‸y\n\n  para\n  more")).toBe("- x\n1. ‸y\n\n   para\n   more");
    expect(outdented("- x\n  1. ‸y\n  ```\n  code\n  ```")).toBe("- x\n1. ‸y\n   ```\n   code\n   ```");
    expect(outdented("- x\n  1. a\n  2. ‸y\n  3. c\n\n  para")).toBe("- x\n  1. a\n2. ‸y\n   1. c\n\n   para");
  });

  it("moves in once under the last of several moved items", () => {
    expect(outdented("- x\n  1. «a\n  2. b\n  3. c»\n\n  para")).toBe("- x\n1. «a\n2. b\n3. c»\n\n   para");
    expect(outdented("- x\n  1. «a\n  2. b»\n  - c")).toBe("- x\n1. «a\n2. b»\n   - c");
  });

  it("moves itself where the selection takes it", () => {
    expect(outdented("- x\n   1. «y\n  - c»")).toBe("- x\n1. «y\n- c»");
  });

  it("stays where it is under a parent no narrower", () => {
    expect(outdented("- x\n  - ‸y\n\n  para")).toBe("- x\n- ‸y\n\n  para");
  });
});

describe("an outdent across two parents with lists after them", () => {
  // Each moved item's walk stops only where its own list is joined.
  it("counts every list on", () => {
    expect(outdented("- p\n  1. «b\n\n1. x\n2. w\n   1. c»\n3. y\n4. z")).toBe("- p\n1. «b\n\n2. x\n3. w\n4. c»\n5. y\n6. z");
  });
});

describe("the items after an outdented item at different columns", () => {
  it("each move in to its text", () => {
    expect(outdented("- a\n  1. ‸b\n   2. c\n  3. d")).toBe("- a\n1. ‸b\n   1. c\n   2. d");
  });
});

describe("Enter on an empty sub-item before an empty line", () => {
  // The empty item ends at the empty line, so the items after it are its
  // siblings in the outer list.
  it("counts the items after it on in the outer list", () => {
    expect(outdented("1. a\n\n   1. ‸\n\n   2. c\n2. d", "Enter")).toBe("1. a\n\n2. ‸\n\n   3. c\n4. d");
  });
});

describe("moved items that repeated the item before them", () => {
  // The item before them still stands there, so they repeat it still.
  it("repeat it where every item of their list moved", () => {
    expect(outdented("- q\n  1. «b\n  1. c»")).toBe("- q\n1. «b\n1. c»");
    expect(outdented("- q\n  1. «b\n  1. c»\n1. d\n1. e")).toBe("- q\n1. «b\n1. c»\n1. d\n1. e");
  });

  it("count on where they counted", () => {
    expect(outdented("- q\n  1. «b\n  2. c»")).toBe("- q\n1. «b\n2. c»");
  });
});

describe("the items after an outdented item that start a sub-list of their own", () => {
  // They write their numbers as the first of them does.
  it("keep their leading zeros", () => {
    expect(outdented("- a\n  1. b‸\n  007. c\n  008. d")).toBe("- a\n1. b‸\n   001. c\n   002. d");
  });
});

describe("a list that comes to follow moved items that already have a way", () => {
  // Its first item takes the way of the list it joins; the rest keep their
  // relation to the item before them.
  it("takes their list's way", () => {
    expect(outdented("- p\n  1. «b\n  2. c»\n1. x\n1. y")).toBe("- p\n1. «b\n2. c»\n3. x\n3. y");
    expect(outdented("- p\n  1. «b\n  1. c»\n1. x\n2. y")).toBe("- p\n1. «b\n1. c»\n1. x\n2. y");
  });
});

describe("an outdented item whose number grows a digit over further lines", () => {
  // The spaces after its marker cannot take up the digit, so its text and
  // further lines move with it, and the items after count on.
  it("moves its text and further lines", () => {
    expect(outdented("8. a\n9. b\n   1. ‸c\n   2. d\n10. e")).toBe("8. a\n9. b\n10. ‸c\n    1. d\n11. e");
  });
});

describe("the parent's later content after an empty item an empty line ends", () => {
  // Nothing stands under an empty item past the empty line that ends it.
  it("stays where it is", () => {
    expect(outdented("- a\n\n  10.‸\n\n  more")).toBe("- a\n\n10.‸\n\n  more");
    expect(outdented("- a\n\n  10.‸\n\n  more", "Enter")).toBe("- a\n\n10.‸\n\n  more");
  });
});

describe("the items kept under an outdented item, moved across a tab stop", () => {
  // Numbered where they then stand, their text and further lines keep
  // reading as they did.
  it("keep their further lines in them", () => {
    expect(outdented("- p\n\n  99.\tx‸\n  101.\ty\n\n        more y")).toBe("- p\n\n99.\tx‸\n    1.\ty\n\n        more y");
  });
});

describe("an item with a tab after its marker that a wider number leaves in place", () => {
  // The tab takes up the digit, so the item takes its number and the walk
  // goes on past it.
  it("counts on past it", () => {
    const doc = "1. a\n   1. ‸b\n2. x2\n3. x3\n4. x4\n5. x5\n6. x6\n7. x7\n8. x8\n9.\tj\n10. k";
    expect(outdented(doc)).toBe("1. a\n2. ‸b\n3. x2\n4. x3\n5. x4\n6. x5\n7. x6\n8. x7\n9. x8\n10.\tj\n11. k");
  });
});

describe("an item after an outdented one that opens with an empty line", () => {
  // It cannot interrupt the moved item's text, so it stays its sibling.
  it("stays beside it", () => {
    expect(outdented("- x\n  1. ‸y\n  2.\n     text")).toBe("- x\n1. ‸y\n  2.\n     text");
  });
});

describe("a tab after the marker that would take up a wider number over code or an empty item", () => {
  // Code past the marker and an empty item's contents start at the marker's
  // end, so a wider number moves them: one line keeps its number, and an
  // item with further lines moves them with it.
  it("does not count as room", () => {
    expect(outdented("8. a\n   1. ‸b\n9.\t\tcode")).toBe("8. a\n9. ‸b\n9.\t\tcode");
    expect(outdented("8. a\n   1. ‸b\n9.\t\n   x\n10. z")).toBe("8. a\n9. ‸b\n10.\t\n    x\n11. z");
  });
});

describe("the parent's later content after an empty moved item that gains items", () => {
  // The items moved in under it carry it past the empty line, so the
  // content goes under it as under any moved item.
  it("moves in under it", () => {
    expect(outdented("- a\n  1. x\n  2. ‸\n  3. y\n\n  para\n")).toBe("- a\n  1. x\n2. ‸\n   1. y\n\n   para\n");
  });
});

describe("Shift-Tab on an item that stays in its list", () => {
  // It never counted on from the item before it, nor the item after it
  // from it, so no number changes.
  it("changes no number", () => {
    expect(outdented("   3. a\n  7. b‸")).toBe("   3. a\n7. b‸");
    expect(outdented("  9. a‸\n1. b")).toBe("9. a‸\n1. b");
  });
});

describe("a list of the parent's that Shift-Tab moves right under the item's text", () => {
  // Past 1 it would read as the item's text.
  it("counts from 1", () => {
    expect(outdented("- a\n  1. b‸\n  7) c")).toBe("- a\n1. b‸\n   1) c");
  });
});

describe("Shift-Tab where the parent's next item falls under the moved item's text", () => {
  // Right under its paragraph, a number past 1 would read as that text.
  it("counts it from 1", () => {
    expect(outdented("1. c\n   - x‸\n  2. a")).toBe("1. c\n- x‸\n  1. a");
    expect(outdented("1. c\n   - x‸\n  2. a\n  3. b")).toBe("1. c\n- x‸\n  1. a\n  2. b");
  });
});

describe("Shift-Tab before items that did not count on", () => {
  // Only an item that counted on from the one before it counts on now;
  // any other keeps its number.
  it("leaves their numbers", () => {
    expect(outdented("9. a\n   1. ‸b\n0. c\n2. d")).toBe("9. a\n10. ‸b\n0. c\n2. d");
    expect(outdented("9. a\n   1. ‸b\n   2. x\n5. c\n7. d")).toBe("9. a\n10. ‸b\n    1. x\n5. c\n7. d");
  });

  it("repeats a number an item repeated", () => {
    expect(outdented("5. a\n   1. b‸\n6. c\n6. d\n7. e")).toBe("5. a\n6. b‸\n7. c\n7. d\n8. e");
  });

  it("counts on those that did", () => {
    expect(outdented("9. a\n   1. ‸b\n10. c\n11. d\n15. e")).toBe("9. a\n10. ‸b\n11. c\n12. d\n15. e");
  });
});

describe("Shift-Tab over selected items that kept their own numbers", () => {
  // An item that neither counted on from the selected item before it nor
  // repeated it keeps its number as both move.
  it("keeps them", () => {
    expect(outdented("3. h\n  «2. a\n   0. q»")).toBe("3. h\n«2. a\n0. q»");
  });

  it("keeps them as they join another list", () => {
    expect(outdented("3. h\n   «1. a\n   0. q»")).toBe("3. h\n«4. a\n0. q»");
  });

  it("keeps how they followed one another", () => {
    expect(outdented("3. h\n  «2. a\n   3. q»")).toBe("3. h\n«2. a\n3. q»");
    expect(outdented("3. h\n  «2. a\n   2. q»")).toBe("3. h\n«2. a\n2. q»");
  });
});

describe("an outdented number that widens, before a quote of its own", () => {
  it("numbers the item after it past the widened width", () => {
    expect(outdented("8. a\n   1. b‸\n9. c\n  > v")).toBe("8. a\n9. b‸\n10. c\n  > v");
  });
});

describe("an outdent that widens the number of an item with further lines", () => {
  it("numbers the item after it and moves its further lines with its text", () => {
    expect(outdented("+\n  11.‸\n3. a\n   b")).toBe("+\n11.‸\n12. a\n    b");
  });
});

describe("an outdented item that starts a list of numbers that all repeat", () => {
  it("leaves the items after it repeating", () => {
    expect(outdented("   1. w7‸\n   1. w10\n1. w12\n1. w15")).toBe("1. w7‸\n   1. w10\n1. w12\n1. w15");
    expect(outdented(">    1. w7‸\n>    1. w10\n> 1. w12\n> 1. w15")).toBe("> 1. w7‸\n>    1. w10\n> 1. w12\n> 1. w15");
  });
});

describe("an outdented item that takes its following sibling in under its text", () => {
  it("numbers the items left beside it, not as that sub-list", () => {
    expect(outdented("   5. w7‸\n   5. w10\n5. w12\n5. w15")).toBe("5. w7‸\n   1. w10\n5. w12\n5. w15");
    expect(outdented("   5. w7‸\n   6. w10\n7. w12\n8. w15")).toBe("5. w7‸\n   1. w10\n6. w12\n7. w15");
  });
});

