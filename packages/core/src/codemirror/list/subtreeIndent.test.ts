// @vitest-environment jsdom
// Tab and Shift-Tab move an item with everything in it: its further
// paragraphs, its fenced code and the items nested under it keep their
// place in it, as CommonMark reads them by column.
import { describe, expect, it } from "vitest";

import { marked, mount, press, unmount } from "../lineKeys/drive";

function pressed(doc: string, shift: boolean): string {
  const view = mount(doc);
  try {
    press(view, { key: "Tab", shift });
    return marked(view);
  } finally {
    unmount(view);
  }
}

const FENCE = "```";

describe("Shift-Tab moves an item with its lines", () => {
  it("keeps a further paragraph in the item", () => {
    expect(pressed("- a\n  - ‸b\n\n    more", true)).toBe("- a\n- ‸b\n\n  more");
    expect(pressed("- a\n\t- ‸b\n\n\t  more", true)).toBe("- a\n- ‸b\n\n  more");
    expect(pressed("> - a\n>   - ‸b\n>\n>     more", true)).toBe("> - a\n> - ‸b\n>\n>   more");
  });

  it("leaves a lazy line where it stands", () => {
    expect(pressed("- one\n  - «two\n  word» text", true)).toBe("- one\n- «two\n  word» text");
  });

  it("keeps fenced code in the item", () => {
    expect(pressed(`- a\n  - ‸b\n    ${FENCE}\n    x\n    ${FENCE}`, true)).toBe(`- a\n- ‸b\n  ${FENCE}\n  x\n  ${FENCE}`);
  });

  it("keeps the items nested under it", () => {
    expect(pressed("- a\n  - ‸b\n    - c", true)).toBe("- a\n- ‸b\n  - c");
    expect(pressed("- a\n  - «b\n    - c»", true)).toBe("- a\n- «b\n  - c»");
  });
});

describe("Tab moves an item with its lines", () => {
  it("keeps a further paragraph in the item", () => {
    expect(pressed("- a\n- ‸b\n\n  more", false)).toBe("- a\n  - ‸b\n\n    more");
  });

  it("keeps the items nested under it", () => {
    expect(pressed("- a\n- ‸b\n  - c", false)).toBe("- a\n  - ‸b\n    - c");
    expect(pressed("- a\n- «b\n  - c»", false)).toBe("- a\n  - «b\n    - c»");
  });

  it("moves the lines of an ordered item by its new number's width too", () => {
    const nine = Array.from({ length: 9 }, (_, i) => `${i + 1}. i`).join("\n");
    expect(pressed(`${nine}\n10. ‸b\n\n    more`, false)).toBe(`${nine}\n   1. ‸b\n\n      more`);
  });
});

describe("an item with a tab after its marker", () => {
  // The tab reaches the next tab stop, so the item's text moves by what
  // its marker's move does to that stop, not by the marker's move.
  it("moves its further lines with its text", () => {
    // `-` at column 2 and `-` at 0 both reach the stop at 4: the text
    // stays, and so do its lines.
    expect(pressed("- a\n-\t‸b\n\n    more", false)).toBe("- a\n  -\t‸b\n\n    more");
    expect(pressed("- a\n  -\t‸b\n\n      more", true)).toBe("- a\n-\t‸b\n\n      more");
    expect(pressed("1. a\n2.\t‸b\n\n    more", false)).toBe("1. a\n   1.\t‸b\n\n        more");
    expect(pressed("1. a\n   1.\t‸b\n\n        more", true)).toBe("1. a\n2.\t‸b\n\n    more");
  });
});

describe("an item whose tab after its marker would reach five columns", () => {
  // Five columns after the marker make the text code, so the gap is
  // written as the spaces it was and the text stays what it was.
  it("keeps its text as text, or as code", () => {
    expect(pressed("- a\n- \t‸b\n\n    more", false)).toBe("- a\n  -   ‸b\n\n      more");
    expect(pressed("- a\n  - \t‸b", true)).toBe("- a\n-     ‸b");
  });
});

describe("Tab nests an item under the text of the item above", () => {
  // A child stands at its parent's text column, counted from where the
  // quote's content starts on its own line.
  it("past extra space after the item's marker", () => {
    expect(pressed("-   a\n- ‸b", false)).toBe("-   a\n    - ‸b");
    expect(pressed("1.  a\n2. ‸b", false)).toBe("1.  a\n    1. ‸b");
  });

  it("in a quote written without a space after its mark", () => {
    expect(pressed(">- a\n>- ‸b", false)).toBe(">- a\n>   - ‸b");
    expect(pressed("> - a\n>- ‸b", false)).toBe("> - a\n>   - ‸b");
  });
});

describe("Tab under an item written with a tab after the quote mark", () => {
  // The mark takes one column of the tab; the rest is the item's indent.
  it("nests at that item's text", () => {
    expect(pressed(">\t- a\n> - ‸b", false)).toBe(">\t- a\n>     - ‸b");
  });
});

describe("Tab under an item in a quote inside a list item", () => {
  // Both lines measure from the quote's content, past the list marker.
  it("nests at that item's text", () => {
    expect(pressed("- > - a\n  > - ‸b", false)).toBe("- > - a\n  >   - ‸b");
    expect(pressed("1. > - a\n   > - ‸b", false)).toBe("1. > - a\n   >   - ‸b");
  });
});

describe("Tab over several ordered items", () => {
  // They become one sub-list, numbered from 1 on.
  it("numbers them as one list", () => {
    expect(pressed("1. a\n2. «b\n3. c»", false)).toBe("1. a\n   1. «b\n   2. c»");
    expect(pressed("1. a\n   1. x\n2. «b\n3. c»", false)).toBe("1. a\n   1. x\n   2. «b\n   3. c»");
  });
});

describe("Tab on an ordered item with items after it", () => {
  // The items after it count on from the item before it.
  it("numbers them on", () => {
    expect(pressed("1. a\n2. b‸\n3. c", false)).toBe("1. a\n   1. b‸\n2. c");
    expect(pressed("1. a\n2. «b\n3. c»\n4. d", false)).toBe("1. a\n   1. «b\n   2. c»\n2. d");
    expect(pressed("1. a\n1. b‸\n1. c", false)).toBe("1. a\n   1. b‸\n1. c");
  });
});

describe("Tab and Shift-Tab over an item whose child has a tab after its marker", () => {
  // The tab reaches another stop once its line moves: it is written as the
  // spaces it spanned, so the child's own children stay in it.
  it("keeps the nesting", () => {
    expect(pressed("- a\n- b‸\n  -\tc\n    - d", false)).toBe("- a\n  - b‸\n    - c\n      - d");
    expect(pressed("- a\n  - b‸\n    -\tc\n        - d", true)).toBe("- a\n- b‸\n  -   c\n      - d");
  });
});

describe("Tab on an ordered item with several items after it", () => {
  it("numbers them all on", () => {
    expect(pressed("1. a\n2. ‸b\n3. c\n4. d", false)).toBe("1. a\n   1. ‸b\n2. c\n3. d");
    expect(pressed("8. a\n9. ‸b\n10. c\n11. d", false)).toBe("8. a\n   1. ‸b\n9. c\n10. d");
  });
});

describe("Tab and Shift-Tab over an item holding code with a tab after a marker", () => {
  // Code is not a list: its tabs are kept.
  it("keeps the code", () => {
    expect(pressed("- a\n- b‸\n  ```\n  -\tx\n  ```", false)).toBe("- a\n  - b‸\n    ```\n    -\tx\n    ```");
    expect(pressed("- a\n  - b‸\n    ```\n    1.\tx\n    ```", true)).toBe("- a\n- b‸\n  ```\n  1.\tx\n  ```");
    expect(pressed("- a\n- b‸\n  2.\tx", false)).toBe("- a\n  - b‸\n    2.\tx");
  });
});

describe("Tab on the only item of a list between two ordered lists", () => {
  // The lists either side join: the one after counts on.
  it("numbers the list after on", () => {
    expect(pressed("1. c\n2. d\n- ‸e\n1. g", false)).toBe("1. c\n2. d\n   - ‸e\n3. g");
  });
});

describe("Tab over a selection whose first item nests under the list above", () => {
  // The items move together: each lands beside the one before it.
  it("keeps them one list", () => {
    expect(pressed("1. c\n2. d\n- «e\n- f»\n1. g", false)).toBe("1. c\n2. d\n   - «e\n   - f»\n3. g");
  });
});

describe("Shift-Tab on an item that leaves its next sibling inside it", () => {
  // Directly under the item's text, a sub-list counts from 1, or it reads
  // as the text. The item stays after `10.`, which it never counted on
  // from, and keeps its number.
  it("numbers the sub-list from 1", () => {
    expect(pressed("10. j\n   1. ‸g\n   1. g", true)).toBe("10. j\n1. ‸g\n   1. g");
    expect(pressed("10. j\n    m\n   1. ‸g\n   1. g", true)).toBe("10. j\n    m\n1. ‸g\n   1. g");
  });
});

describe("Tab in a quote on the first item of a list after another", () => {
  // The quote's marks stand between the lists, not another list.
  it("nests it under the last item of the list above", () => {
    expect(pressed("> - a\n> + ‸b", false)).toBe("> - a\n>   + ‸b");
    expect(pressed("> 1. c\n> - ‸e", false)).toBe("> 1. c\n>    - ‸e");
  });
});

describe("Shift-Tab on a task that leaves its next sibling inside it", () => {
  // A task's text is a paragraph too: the sub-list counts from 1.
  it("numbers the sub-list from 1", () => {
    expect(pressed("1. a\n   3. [ ] ‸b\n   4. c", true)).toBe("1. a\n2. [ ] ‸b\n   1. c");
  });
});

describe("Shift-Tab on an item of a list that repeats one number", () => {
  // The items left under its text count from 1, and keep repeating it.
  it("numbers them all 1", () => {
    expect(pressed("1. x\n   5. ‸a\n   5. b\n   5. c", true)).toBe("1. x\n2. ‸a\n   1. b\n   1. c");
    expect(pressed("1. x\n   3. «a\n   3. b»\n   3. c\n   3. d", true)).toBe("1. x\n2. «a\n3. b»\n   1. c\n   1. d");
  });
});

describe("Shift-Tab on an item whose sub-list the items after it join", () => {
  // Joined, they count on from the sub-list, though they repeated a number.
  it("counts them on", () => {
    expect(pressed("1. x\n   1. ‸a\n      1. s\n   1. b\n   1. c", true)).toBe("1. x\n2. ‸a\n   1. s\n   2. b\n   3. c");
  });
});

describe("Shift-Tab on a bullet with an ordered list after it", () => {
  // Left under its text, the ordered list counts from 1.
  it("numbers the list from 1", () => {
    expect(pressed("- x\n  - ‸a\n  3. b\n  4. c", true)).toBe("- x\n- ‸a\n  1. b\n  2. c");
  });
});

describe("Shift-Tab in a quote on an item whose number would change width", () => {
  // As outside a quote, spaces after a narrower number keep the lines
  // under it where they stand; the item after it stays a level under it.
  it("pads its number", () => {
    expect(pressed("> 1. a\n>    1. b\n>       10. c\n>       11. ‸d\n>       12. e\n>    2. f", true)).toBe("> 1. a\n>    1. b\n>       10. c\n>    2.  ‸d\n>        1. e\n>    3. f");
  });
});

describe("Shift-Tab at the margin before a list its text would reach", () => {
  // `2. b` stands left of the item's text, in a list of its own; the space
  // after the marker widens so the text stays past it.
  it("leaves that list where it stood", () => {
    expect(pressed("  - ‸a\n   2. b\n     1. c", true)).toBe("-   ‸a\n   2. b\n     1. c");
  });
});

describe("Tab on an item with lazy text after it", () => {
  // The lazy line moves with the item and stays its paragraph: a list
  // marker goes four past the item's text, where no list takes it. The
  // parser reads `11. d` under it as an item, as CommonMark does not.
  it("moves the lazy line with the item as text", () => {
    expect(pressed("2.  a\n   - ‸b\n    3.  c\n     11. d", false)).toBe("2.  a\n    - ‸b\n          3.  c\n      1. d");
  });
});

describe("Tab before an item whose number narrows", () => {
  it("pads the number as Backspace does", () => {
    expect(pressed("8. a\n9. ‸b\n10.  c\n     more", false)).toBe("8. a\n   1. ‸b\n9.   c\n     more");
  });
});

describe("Tab before an item that holds a quoted list", () => {
  it("leaves the quoted list's numbers", () => {
    expect(pressed("1. a\n2. ‸b\n3. c\n   > 1. x\n   > 1. y", false)).toBe("1. a\n   1. ‸b\n2. c\n   > 1. x\n   > 1. y");
    expect(pressed("1. a\n2. ‸b\n3. c\n   > 3. x\n   > 3. y", false)).toBe("1. a\n   1. ‸b\n2. c\n   > 3. x\n   > 3. y");
  });
});

describe("a moved item whose code is indented with a tab", () => {
  // The indent up to where the code starts moves; past it, the code's own
  // text reads as it did, whatever column the tab now starts at.
  it("keeps the code's tab", () => {
    expect(pressed("1. a\n2. ‸b\n   ```\n   \tx\n   ```", false)).toBe("1. a\n   1. ‸b\n      ```\n      \tx\n      ```");
    expect(pressed("- a\n- ‸b\n  ```\n  \tx\n  ```", false)).toBe("- a\n  - ‸b\n    ```\n    \tx\n    ```");
  });

  it("keeps the code's text where a tab spans where it starts", () => {
    expect(pressed("- a\n2. z‸\n\n   \t    code", false)).toBe("- a\n  1. z‸\n\n          code");
    expect(pressed("- a\n  1. b‸\n\n     \t code", true)).toBe("- a\n1. b‸\n\n       code");
    expect(pressed("9. a\n   1. b‸\n\n      \t\tcode", true)).toBe("9. a\n10. b‸\n\n          code");
    expect(pressed("9. a\n   1. b‸\n   2. c\n   \t```\n   \tx\n   \t```", true)).toBe("9. a\n10. b‸\n    1. c\n     ```\n     x\n     ```");
  });
});

describe("Shift-Tab on an item whose fence its end closed", () => {
  // Moved left, the fence would take the lines after the item: it is
  // closed where it ended, and they read as they did.
  it("closes the fence", () => {
    expect(pressed("- a\n  - ‸b\n    ```\n   x\n    ```", true)).toBe("- a\n- ‸b\n  ```\n  ```\n   x\n    ```");
  });

  it("closes one that opens on the item's marker line", () => {
    expect(pressed("- a\n  - ‸```\n    code\n  more", true)).toBe("- a\n- ‸```\n  code\n  ```\n  more");
  });

  it("closes one where a tab keeps the item's text and the items after move in", () => {
    expect(pressed("- x\n  -\t‸y\n    ```\n    code\n  - c", true)).toBe("- x\n-\t‸y\n    ```\n    code\n    ```\n    - c");
  });

  it("leaves one that a quote in the item closes", () => {
    expect(pressed("- a\n  - x‸\n    > ~~~\n    > code\n  - y", true)).toBe("- a\n- x‸\n  > ~~~\n  > code\n  - y");
  });
});

describe("Tab on an item with a tab that takes up a narrower number over code", () => {
  it("keeps the number", () => {
    expect(pressed("8. a\n9. ‸b\n10.\t\tcode", false)).toBe("8. a\n   1. ‸b\n10.\t\tcode");
  });
});

describe("an item moved in whose tab takes up the move, with lazy lines", () => {
  // Its lazy lines move as far as its marker, so they stay its paragraph;
  // a fence goes four past the text, where only the paragraph takes it.
  it("moves them with its marker", () => {
    expect(pressed("- p\n  1. ‸y\n  10.\tc\n      ```\n      code\n  - w", true)).toBe("- p\n1. ‸y\n   1.\tc\n            ```\n       code\n   - w");
  });
});

describe("a moved item whose code starts on its marker line past a tab", () => {
  // The code reads from one past the marker, so the space before it is
  // written as the columns it spans and moves with the marker.
  it("keeps the code's text", () => {
    expect(pressed("1. a\n2.\t\tcode‸", false)).toBe("1. a\n   1.      code‸");
    expect(pressed("1. a\n   1.\t\tcode‸", true)).toBe("1. a\n2.       code‸");
    expect(pressed("- a\n-\t\tcode‸", false)).toBe("- a\n  -       code‸");
  });
});

describe("Tab before an item that never counted on", () => {
  // Only items that counted on from the moved one move up.
  it("leaves its number", () => {
    expect(pressed("1. a\n2. b‸\n5. c", false)).toBe("1. a\n   1. b‸\n5. c");
  });
});

describe("Shift-Tab on the first of two items that repeat a number", () => {
  // The list still repeats, so the item after keeps the number.
  it("keeps the repeat", () => {
    expect(pressed("  1. a‸\n  1. b", true)).toBe("1. a‸\n  1. b");
  });
});

describe("Tab with the caret inside the digits it rewrites", () => {
  it("leaves the caret after the new number", () => {
    expect(pressed("1. a\n2. b\n3‸0. c", false)).toBe("1. a\n2. b\n   1‸. c");
  });
});

