// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { pressing } from "./drive";

const WORD = { key: "Backspace", word: true };

describe("a quote after a list marker", () => {
  it("is the innermost mark Backspace takes at the start of the text", () => {
    expect(pressing("x\n- > ‸a", "Backspace")).toBe("x\n- ‸a");
    expect(pressing("x\n1. > > ‸a", "Backspace")).toBe("x\n1. > ‸a");
    expect(pressing("x\n> - ‸a", "Backspace")).toBe("x\n> ‸a");
  });

  it("goes at a caret past hidden inline marks, or with no space after it", () => {
    expect(pressing("x\n- > **‸a**", "Backspace")).toBe("x\n- ‸**a**");
    expect(pressing("- >‸a", "Backspace")).toBe("- ‸a");
    expect(pressing("- a\n- >‸b", "Backspace")).toBe("- a\n- ‸b");
  });

  it("goes by Word-Backspace too, as by Backspace", () => {
    expect(pressing("- > ‸a", WORD)).toBe("- ‸a");
    expect(pressing("- a\n- > ‸b", WORD)).toBe("- a\n- ‸b");
  });

  it("goes with the marker when the line is joined above", () => {
    expect(pressing("x‸\n- > a", "Delete")).toBe("x‸a");
    expect(pressing("x‸\n- > > a", "Delete")).toBe("x‸a");
  });
});

describe("Backspace at the start of a quoted line after hidden inline marks", () => {
  it("joins the line, as with the caret before the marks", () => {
    expect(pressing("> > a\n> > **‸b**", "Backspace")).toBe("> > a‸**b**");
    expect(pressing("> a\n> **‸b**", "Backspace")).toBe("> a‸**b**");
  });
});

describe("the caret arriving at a line with a quote after its list marker", () => {
  it("lands at the text, past the quote mark and its space", () => {
    expect(pressing("x‸\n- > a b", "ArrowRight")).toBe("x\n- > ‸a b");
    expect(pressing("x‸\n1. > > a", "ArrowRight")).toBe("x\n1. > > ‸a");
    expect(pressing("x‸\n> > a b", "ArrowRight")).toBe("x\n> > ‸a b");
    expect(pressing("x‸\n- > a b", "ArrowRight", "ArrowLeft")).toBe("x‸\n- > a b");
    expect(pressing("x‸\n- > a b", "ArrowRight", { key: "Delete", word: true })).toBe("x\n- > ‸ b");
  });
});

describe("ArrowLeft from an empty nested quote line written without its last space", () => {
  it("goes to the line above", () => {
    expect(pressing("a\n> >\n> > ‸b", "ArrowLeft", "ArrowLeft")).toBe("a‸\n> >\n> > b");
  });
});

describe("a line whose quote after a list marker holds an item", () => {
  // The inner item's marker is the line's innermost mark, and its own.
  it("Backspace takes the inner item's marker", () => {
    expect(pressing("- > - ‸a", "Backspace")).toBe("- > ‸a");
    expect(pressing("- > 1. ‸a", "Backspace")).toBe("- > ‸a");
    expect(pressing("- > - ‸a", { key: "Backspace", word: true })).toBe("- > ‸a");
    expect(pressing("- - ‸a", "Backspace")).toBe("- ‸a");
  });

  it("Enter continues the inner list", () => {
    expect(pressing("- > - a‸", "Enter")).toBe("- > - a\n  > - ‸");
    expect(pressing("- - a‸", "Enter")).toBe("- - a\n  - ‸");
  });

  it("ArrowLeft from the text goes to the line above", () => {
    expect(pressing("x\n> > - ‸a", "ArrowLeft")).toBe("x‸\n> > - a");
  });
});

describe("Backspace at a quoted heading after an empty quote line", () => {
  // As outside a quote: the empty line closes and the heading stays.
  it("closes the empty line", () => {
    expect(pressing("> a\n>\n> # ‸x", "Backspace")).toBe("> a\n> # ‸x");
  });
});

describe("a line whose item stands after its parent's marker", () => {
  // The inner item is the line's own; the line moves with the outer one.
  it("Enter on the empty inner item leaves the inner list", () => {
    expect(pressing("- - ‸", "Enter")).toBe("- ‸");
    expect(pressing("- a\n- - ‸", "Enter")).toBe("- a\n- ‸");
    expect(pressing("- > - ‸", "Enter")).toBe("- > ‸");
  });

  it("Tab and Shift-Tab move the line with its outer item", () => {
    expect(pressing("- x\n- - ‸a", "Tab")).toBe("- x\n  - - ‸a");
    expect(pressing("1. x\n2. 1. ‸a", "Tab")).toBe("1. x\n   1. 1. ‸a");
    expect(pressing("- x\n- > - ‸a", "Tab")).toBe("- x\n  - > - ‸a");
    expect(pressing("- x\n  - - ‸a", { key: "Tab", shift: true })).toBe("- x\n- - ‸a");
  });

  it("Enter at the inner item's start opens an item inside the outer one", () => {
    expect(pressing("x\n- 1. ‸a", "Enter")).toBe("x\n- 1. \n  2. ‸a");
    expect(pressing("1. a\n2. 1. ‸b", "Enter")).toBe("1. a\n2. 1. \n   2. ‸b");
    expect(pressing("> x\n> 1. - ‸a", "Enter")).toBe("> x\n> 1. - \n>    - ‸a");
  });

  it("Enter in its task carries the outer marker as spaces", () => {
    expect(pressing("1. - [ ] ‸a", "Enter")).toBe("1. - [ ] \n   - [ ] ‸a");
  });
});

describe("Backspace at the text of an item after its parent's marker", () => {
  // The inner marker goes; the lines under the parent stay in it.
  it("keeps the lines below where they were", () => {
    expect(pressing("- x\n- - ‸a\n  - c", "Backspace")).toBe("- x\n- ‸a\n  - c");
    expect(pressing("- x\n- 1. ‸a\n  2. c", "Backspace")).toBe("- x\n- ‸a\n  1. c");
    expect(pressing("> - x\n> - - ‸a\n>   - c", "Backspace")).toBe("> - x\n> - ‸a\n>   - c");
  });
});

describe("Enter on an empty item after its parent's marker, under text", () => {
  // The parent left empty cannot begin a list directly under text.
  it("leaves the inner list after an empty line", () => {
    expect(pressing("x\n- - ‸", "Enter")).toBe("x\n\n- ‸");
    expect(pressing("x\n1. - ‸\n2. b", "Enter")).toBe("x\n\n1. ‸\n2. b");
    expect(pressing("> x\n> - - ‸", "Enter")).toBe("> x\n>\n> - ‸");
  });
});

describe("Enter at the start of an ordered item under an item with no text", () => {
  // `- ` is not text: the new item needs no empty line.
  it("opens the item directly above", () => {
    expect(pressing("- \n  1. ‸a", "Enter")).toBe("- \n  1. \n  2. ‸a");
    expect(pressing("- x\n- \n  1. ‸a", "Enter")).toBe("- x\n- \n  1. \n  2. ‸a");
  });
});

describe("Enter on an empty item after its parent's marker, beside text it cannot continue", () => {
  // Only a paragraph in the parent's own container would take the parent
  // in; the empty line goes in only then, in the quote the line is in.
  it("leaves the inner list without an empty line", () => {
    expect(pressing("- a\n- 1. - ‸", "Enter")).toBe("- a\n- 1. ‸");
    expect(pressing("1. a\n2. - - ‸\n3. c", "Enter")).toBe("1. a\n2. - ‸\n3. c");
    expect(pressing("x\n1. - - ‸", "Enter")).toBe("x\n1. - ‸");
    expect(pressing("# x\n- - ‸", "Enter")).toBe("# x\n- ‸");
    expect(pressing("> x\n- - ‸", "Enter")).toBe("> x\n- ‸");
  });

  it("keeps the quote on the empty line", () => {
    expect(pressing("- > x\n  > - - ‸", "Enter")).toBe("- > x\n  >\n  > - ‸");
    expect(pressing("1. > x\n   > - - ‸", "Enter")).toBe("1. > x\n   >\n   > - ‸");
  });
});

describe("Enter above an item under a task's text or a link reference", () => {
  // Both are paragraphs to GitHub: an empty item under one reads as it.
  it("puts an empty line above the new item", () => {
    expect(pressing("- [ ] text\n  1. ‸a", "Enter")).toBe("- [ ] text\n\n  1. \n  2. ‸a");
    expect(pressing("- [ ] text\n  - - ‸", "Enter")).toBe("- [ ] text\n\n  - ‸");
    expect(pressing("[x]: /u\n- - ‸", "Enter")).toBe("[x]: /u\n\n- ‸");
    expect(pressing("[x]: /u\n1. ‸a", "Enter")).toBe("[x]: /u\n\n1. \n2. ‸a");
    expect(pressing("> [x]: /u\n> - ‸a", "Enter")).toBe("> [x]: /u\n>\n> - \n> - ‸a");
  });
});

describe("Backspace at an ordered item's text after its parent's marker", () => {
  // The items after it stand right under the text: they count from 1.
  it("numbers the items after it from 1", () => {
    expect(pressing("- 1. ‸f\n  2. g\n  3. h", "Backspace")).toBe("- ‸f\n  1. g\n  2. h");
    expect(pressing("> - 1. ‸f\n>   2. g", "Backspace")).toBe("> - ‸f\n>   1. g");
  });
});

describe("Backspace at an inner ordered item's text, the items after it under that text", () => {
  // Joining the item's sub-list they count on from it.
  it("count on from a sub-list they join", () => {
    expect(pressing("- 1. ‸f\n     1. s\n  1. g\n  1. h", "Backspace")).toBe("- ‸f\n     1. s\n  2. g\n  3. h");
  });

  // A list right after it, of the other delimiter, starts under the text too.
  it("number a list of the other delimiter from 1", () => {
    expect(pressing("- 1. ‸f\n  2) g", "Backspace")).toBe("- ‸f\n  1) g");
  });

  // A narrower number keeps the item's text where it stands.
  it("narrow a number with spaces in its place", () => {
    expect(pressing("- 9. ‸f\n  10. g\n      x", "Backspace")).toBe("- ‸f\n  1.  g\n      x");
  });
});

describe("Enter on an empty inner ordered item with items after it", () => {
  it("numbers them as Backspace does", () => {
    expect(pressing("- 5. ‸\n     1. s\n  6. b\n  7. c", "Enter")).toBe("- ‸\n     1. s\n  2. b\n  3. c");
  });
});

describe("Backspace at an inner bullet's text with an ordered list after it", () => {
  it("numbers the list from 1", () => {
    expect(pressing("- - ‸f\n  3. g\n  4. h", "Backspace")).toBe("- ‸f\n  1. g\n  2. h");
  });
});

describe("Backspace at an inner ordered item's text with a sub-list four columns past the text", () => {
  // The sub-list's marker comes in to three past the text, which keeps it
  // an item; the items after it count on from it.
  it("keeps the sub-list an item", () => {
    expect(pressing("- 1. ‸a\n      1. x\n  2. b", "Backspace")).toBe("- ‸a\n   1. x\n  2. b");
  });
});

describe("Backspace at an inner ordered item's text, an item after it narrowing", () => {
  // A tab after a narrower marker still reaches the text's column.
  it("narrows a number a tab follows", () => {
    expect(pressing("- 1. ‸a\n  10.\tb\n      x", "Backspace")).toBe("- ‸a\n  1.\tb\n      x");
  });
});

describe("Backspace at an inner item's text over a sub-list that cannot follow a paragraph", () => {
  it("numbers the items after it as the paragraph leaves them", () => {
    expect(pressing("- 1. ‸a\n     3. x\n  2. b", "Backspace")).toBe("- ‸a\n     1. x\n  2. b");
  });
});

describe("Enter or Backspace on an empty item after its parent's marker, items after it past an empty line", () => {
  // The parent, now empty, ends at the empty line: the items after it are
  // its siblings and count on from it.
  it("counts them on in the parent's list", () => {
    expect(pressing("1. a\n2. 3.‸\n\n   4. b\n\n   5. c\n3. d", "Backspace")).toBe("1. a\n2. ‸\n\n   3. b\n\n   4. c\n5. d");
    expect(pressing("1. a\n2. 3.‸\n\n   4. b\n\n   5. c\n3. d", "Enter")).toBe("1. a\n2. ‸\n\n   3. b\n\n   4. c\n5. d");
  });

  // Past the reach of every list there, they would be code: Enter does
  // nothing.
  it("does nothing where they would become code", () => {
    expect(pressing("- 1. 1. ‸\n\n      2. b", "Enter")).toBe("- 1. 1. ‸\n\n      2. b");
  });
});
