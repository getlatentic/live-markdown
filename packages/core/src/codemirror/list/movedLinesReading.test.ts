// @vitest-environment jsdom
// Tab and Shift-Tab move an item's lines; they must not change what those
// lines are. Each case compares how commonmark.js reads the document before
// and after the key: the text of every code block, and how many list items
// there are, which a line turned into an item or text would change.
import { HtmlRenderer, Parser } from "commonmark";
import { describe, expect, it } from "vitest";

import { pressing } from "../lineKeys/drive";

const SHIFT_TAB = { key: "Tab", shift: true } as const;

function html(doc: string): string {
  return new HtmlRenderer().render(new Parser().parse(doc.replace(/[‸«»]/g, "")));
}

const codes = (doc: string) => [...html(doc).matchAll(/<code>([\s\S]*?)<\/code>/g)].map((m) => m[1]);
const items = (doc: string) => (html(doc).match(/<li[ >]/g) ?? []).length;

function expectCodeKept(doc: string, key: Parameters<typeof pressing>[1]) {
  expect(codes(pressing(doc, key))).toEqual(codes(doc));
}

function expectItemsKept(doc: string, key: Parameters<typeof pressing>[1]) {
  expect(items(pressing(doc, key))).toBe(items(doc));
}

describe("code after a marker's tab, as its item moves", () => {
  it("keeps a tab that is the code's own", () => {
    expectCodeKept("- a\n    1.\t\t\tcode‸", SHIFT_TAB);
  });

  it("keeps it in a sub-item the move carries", () => {
    expectCodeKept("- a\n- b‸\n  - \t\tcode", "Tab");
    expectCodeKept("* \n   1.\t‸\n  - \t\tcode", SHIFT_TAB);
  });
});

describe("a number of another width over a tab after the marker", () => {
  it("keeps text as text and code as code", () => {
    const doc = "9. a\n   1. \tb‸\n      cont";
    expect(codes(pressing(doc, SHIFT_TAB))).toEqual([]);
    expectCodeKept("10. \tcode\n- ‸\n  cont\n  cont\n2. \t\tcode\n\t   x", "Tab");
  });
});

describe("lazy text that could start a block, as its item moves in", () => {
  it("stays text", () => {
    expectItemsKept("007. \n  2.\tx‸\n\t1.\tb", "Tab");
    expectItemsKept("- p\n\n10.  a‸\n    * b", "Tab");
    expectItemsKept("10. a\n  2.\tx‸\n\t- b", "Tab");
  });

  it("stays text where the item's new list could take it", () => {
    expectItemsKept("007. a\n   2.\tc‸\n    5. x", "Tab");
  });
});

describe("a fence the move closes", () => {
  it("closes where the code ends, not as code of its own", () => {
    expectCodeKept("  1. b‸\n   10.    ```\n99. x", SHIFT_TAB);
    expectCodeKept("   3. a\n  007. \t```‸\n      x", SHIFT_TAB);
  });

  it("is not added where the number stays", () => {
    expectCodeKept("   6. a\n  007. \t```‸\n      x", SHIFT_TAB);
  });
});

describe("a line after the item that its moved text would reach", () => {
  // Moving left, the item's text column passes a line that stood outside
  // it; that line must stay outside.
  it("stays outside the item", () => {
    expectCodeKept("1. a\n 007. b‸\n\n      c\n\n     code", SHIFT_TAB);
    expectItemsKept(" - a‸\n  - b", SHIFT_TAB);
  });
});

describe("an item's own code at the margin, before a line its text would reach", () => {
  // Code on the marker line starts one past the marker; no space after it
  // can keep the line out and the code code, so the item stays.
  it("stays code", () => {
    expectCodeKept("  1.     # h‸\n   x", SHIFT_TAB);
    expectCodeKept("  7.     b‸\n    c", SHIFT_TAB);
  });
});

describe("a list of the parent's moved under the item's text", () => {
  it("stays a list", () => {
    expectItemsKept("- a\n  1. b‸\n  7) c", SHIFT_TAB);
  });
});

describe("Tab into an item whose text opens a fence its end closes", () => {
  it("closes the fence before the moved item", () => {
    expectItemsKept("9. ```\n- a‸", "Tab");
    expectCodeKept("9. ```\n- a‸", "Tab");
  });
});

describe("an item's own lazy line that could start a block, as its text moves left", () => {
  it("stays its paragraph", () => {
    expectItemsKept("  1)  a‸\n     - b", SHIFT_TAB);
  });
});

describe("a list moved under the item's text that the numbering also reaches", () => {
  it("is numbered once", () => {
    expectItemsKept("- a\n  1) ‸c\n   10. x\n   11. y", SHIFT_TAB);
    expectItemsKept("1. x\n   -    ‸a\n     007. y", SHIFT_TAB);
  });
});

describe("Tab under an item whose fence a sub-item holds", () => {
  // The sub-item's end closes it; no fence is written.
  it("writes no closing fence", () => {
    expectCodeKept("- a\n  - z\n«  - ```\n- c»", "Tab");
    expect(pressing("- a\n  - ```\n    code\n- ‸b", "Tab")).toBe("- a\n  - ```\n    code\n  - ‸b");
  });
});

describe("a lazy line of an item whose text opens a list", () => {
  // It continues the inner item's paragraph: four past that item's text.
  it("stays text", () => {
    expectItemsKept("1. a\n  2. - ‸x\n\t3) y", "Tab");
  });
});

describe("a lazy line as Tab nests an item whose number narrows", () => {
  it("stays text", () => {
    expectItemsKept(" 2. z\n‸  007. c\n    1. x", "Tab");
    expectItemsKept(" 1) x\n  007. ‸- x\n    -     code", "Tab");
  });
});

describe("a margin code item with a tab after its marker", () => {
  it("stays where no space keeps the next line out", () => {
    expectCodeKept("   -\t   co‸de\n\n    x", SHIFT_TAB);
  });
});

describe("Shift-Tab out from under a wide parent", () => {
  // The lines the item takes under its text go no further than its text,
  // so they stay its items and paragraphs, not code or lazy text.
  it("keeps the items and paragraphs after it", () => {
    expectItemsKept("010. x\n      - b\n      - f‸\n      - a", SHIFT_TAB);
    expectItemsKept("010. x\n      - f‸\n      - a", SHIFT_TAB);
    expectCodeKept("010. x\n      - b\n      - f‸\n\n      para", SHIFT_TAB);
    expectCodeKept("010. x\n      - b\n      - f‸\n\n      - a", SHIFT_TAB);
    expectItemsKept("010. x\n      - b\n      - f‸\n\n      - a", SHIFT_TAB);
    expectCodeKept("010. x\n      - f‸\n\n          code", SHIFT_TAB);
  });

  it("moves them to its text", () => {
    expect(pressing("010. x\n      - f‸\n      - a", SHIFT_TAB)).toBe("010. x\n- f‸\n  - a");
    expect(pressing("010. x\n      - f‸\n\n      para", SHIFT_TAB)).toBe("010. x\n- f‸\n\n   para");
  });
});

describe("Shift-Tab on an empty item, the lines after it left behind", () => {
  // A line right under an empty item at the margin would join it once its
  // text moves left, and no space after an empty marker keeps it out: the
  // item stays.
  it("stays at the margin over code its list's last empty item ends before", () => {
    const doc = "    1. \tcode\n  7. ‸\n   10.    \n      2.    \tcode";
    expectCodeKept(doc, SHIFT_TAB);
    expectItemsKept(doc, SHIFT_TAB);
  });

  it("stays at the margin over a line that would join it", () => {
    for (const doc of ["  3.‸\n    - a", "   9.‸\n\ta"]) expect(pressing(doc, SHIFT_TAB), doc).toBe(doc);
  });

  // Out of a parent, it ends at the empty line after it, so the parent's
  // later content falls out with it: its code keeps its text.
  it("keeps the code of the parent's content", () => {
    expectCodeKept("*     e\n   *    ```\n  *‸\n\n      - x y", SHIFT_TAB);
    expect(pressing("- a\n  *‸\n\n      code", SHIFT_TAB)).toBe("- a\n*‸\n\n    code");
  });

  // It falls into the parent's container, wherever the parent's marker
  // stands in it.
  it("keeps its reading under an indented parent", () => {
    expectCodeKept(" - a\n   * ‸\n\n         code", SHIFT_TAB);
    expect(html(pressing("  10. \n       10. ‸\n\n         p", "Enter"))).toContain("<p>p</p>");
    expectCodeKept("- g\n  - a\n    * ‸\n\n          code", SHIFT_TAB);
    expectCodeKept("> - a\n>   * ‸\n>\n>       code", SHIFT_TAB);
  });

  it("moves where nothing follows it", () => {
    expect(pressing("  3.‸\n\n    code", SHIFT_TAB)).toBe("3.‸\n\n    code");
    expect(pressing("- a\n  *‸", SHIFT_TAB)).toBe("- a\n*‸");
  });
});

describe("Tab nesting a list's last item under an item of the list before", () => {
  // Past its list, a line that stood outside both lists would fall under
  // that item's text and join it: the item stays.
  it("keeps the code after its list", () => {
    expectCodeKept("  * x\n   1. a‸\n\n    code", "Tab");
    expect(pressing("  * x\n   1. a‸\n\n    code", "Tab")).toBe("  * x\n   1. a‸\n\n    code");
  });

  it("moves where nothing after its list would join", () => {
    expect(pressing("  * x\n   1. a‸\n\nz", "Tab")).toBe("  * x\n    1. a‸\n\nz");
  });
});

describe("a line past a quoted list's quote, as an item of it moves", () => {
  // Past the quote's end, a line can never join an item inside it.
  it("lets a margin item move", () => {
    expect(pressing(">  - ‸\n>  - b\n\n    code", SHIFT_TAB)).toBe("> - ‸\n>  - b\n\n    code");
    expect(pressing(">  - a‸\n\n       code", SHIFT_TAB)).toBe("> - a‸\n\n       code");
    expect(pressing(">  - a‸\n\n    code", SHIFT_TAB)).toBe("> - a‸\n\n    code");
  });

  it("lets Tab nest the last item", () => {
    expect(pressing("> - a\n> - b‸\n\n  x", "Tab")).toBe("> - a\n>   - b‸\n\n  x");
    expect(pressing("- q\n  > - a\n  > - b‸\n\n  x", "Tab")).toBe("- q\n  > - a\n  >   - b‸\n\n  x");
  });
});

describe("Shift-Tab out of a parent that ends its list", () => {
  // The item lands last in the parent's list, so the line after that list
  // follows it: the text keeps clear of it, as at the margin.
  it("keeps the code after the list", () => {
    for (const doc of ["  -   a\n      - c‸\n        ```\n    x", "\t3. a\n  2. b\n    1.  c\n     - ```‸\n  \t* e", "- a\n  - c‸\n\n    x"]) {
      expectCodeKept(doc, SHIFT_TAB);
      expectItemsKept(doc, SHIFT_TAB);
    }
  });
});

describe("a lazy line of a sub-item, as the item around it moves", () => {
  // It continues the sub-item's paragraph, so it goes past that text.
  it("stays that paragraph's text", () => {
    expectItemsKept("   007. a\n\n  10. b‸\n      1.  c\n    1. d", "Tab");
    expectItemsKept("   - ‸\n     1. b\n    - \tc", "Enter");
    expectCodeKept("   - ‸\n     1. b\n    - \tc", "Enter");
  });
});

describe("Shift-Tab on an item ending in a quote, the parent's quote right after it", () => {
  // Under the item's text, the parent's quote would continue the item's:
  // two quotes would read as one. The item stays.
  it("keeps the quotes apart", () => {
    for (const doc of ["-\n    9. > q‸\n  > b\n  9.    a", "- x\n  - > q‸\n  > b"]) expect(pressing(doc, SHIFT_TAB), doc).toBe(doc);
  });

  it("moves past an empty line between them", () => {
    expect(pressing("- x\n  - > q‸\n\n  > b", SHIFT_TAB)).toBe("- x\n- > q‸\n\n  > b");
  });

  // A quote a sibling ends with stays a level deeper, under the sibling.
  it("moves where the quote is a sibling's", () => {
    expect(pressing("- a\n  - b‸\n  - c\n    > q\n  > p", SHIFT_TAB)).toBe("- a\n- b‸\n  - c\n    > q\n  > p");
    expect(pressing("- x\n  - y‸\n    - > q\n  > b", SHIFT_TAB)).toBe("- x\n- y‸\n  - > q\n  > b");
  });
});

describe("Shift-Tab on a code item before an empty sibling", () => {
  // Past code, an empty item can start a list under the item's text.
  it("keeps the sibling an item", () => {
    const doc = "9.     code\n    007.     code‸\n    3.";
    expectItemsKept(doc, SHIFT_TAB);
    expectCodeKept(doc, SHIFT_TAB);
    expect(pressing(doc, SHIFT_TAB)).toBe("9.     code\n10.     code‸\n    7.");
  });
});

describe("Shift-Tab at the margin over siblings with a lazy marker line", () => {
  // The siblings come under the item's text where they stand, so a lazy
  // line that could start a block would start one there: the item stays.
  it("keeps the lazy line text", () => {
    const doc = "\n 2. c\n\n   2. ‸\n   3. l\n    1.\t> q";
    expectItemsKept(doc, SHIFT_TAB);
    expect(pressing(doc, SHIFT_TAB)).toBe(doc);
  });

  it("moves where the lazy line stays past the text", () => {
    expect(pressing(" 1. ‸a\n 2. l\n        1. q", SHIFT_TAB)).toBe("1. ‸a\n 2. l\n        1. q");
  });
});

describe("Shift-Tab where the siblings after the item stay", () => {
  // The parent's later content follows those siblings, not the moved item:
  // it stays where it stands.
  it("leaves the parent's content", () => {
    const doc = "- a\n  1.   text‸\n  10.\t\n        x\n  - c";
    expectItemsKept(doc, SHIFT_TAB);
    expect(pressing(doc, SHIFT_TAB)).toBe("- a\n1.   text‸\n  10.\t\n        x\n  - c");
  });
});

describe("Tab on an item whose marker narrows, a lazy line at the margin", () => {
  // The text stays where it was, so the lazy line stays too: it never
  // moves past its own line's start.
  it("keeps the line", () => {
    expect(pressing(" 3. c\n   007.\tc‸\ncode", "Tab")).toBe(" 3. c\n    1.\tc‸\ncode");
    expect(pressing(" 3.« c\n   007.\tc»\ncode", "Tab")).toBe(" 3.« c\n    1.\tc»\ncode");
  });
});

describe("Shift-Tab over a selection running past the item's list", () => {
  // The line after the list is selected and moves out with the item.
  it("moves the item with the rest of the selection", () => {
    expect(pressing("«  -     b\n  1) c»", SHIFT_TAB)).toBe("«-     b\n1) c»");
    expect(pressing("1.  c\n«    1.     b\n   1)     c»", SHIFT_TAB)).toBe("1.  c\n«2.     b\n1)     c»");
  });

  // Only an item moves: a selected paragraph or code line stays where it is.
  it("keeps out a selected line that is no item", () => {
    expect(pressing("«  - b\n\n  c»", SHIFT_TAB)).toBe("«-  b\n\n  c»");
    expect(pressing("«  - b\n»\n  c", SHIFT_TAB)).toBe("«-  b\n»\n  c");
    for (const doc of ["«  1.  # h\n\t1. # h\n\t007.  a\n3.     > q»"]) {
      expectCodeKept(doc, SHIFT_TAB);
      expectItemsKept(doc, SHIFT_TAB);
    }
    // The item after would stay, so it keeps nothing out.
    const stays = "«  - d\n  1)  \n   > s»";
    expectItemsKept(stays, SHIFT_TAB);
    expect(html(pressing(stays, SHIFT_TAB))).toBe(html(stays));
    const code = "«  2.     code\n    10. b»";
    expectCodeKept(code, SHIFT_TAB);
    expectItemsKept(code, SHIFT_TAB);
  });
});

describe("Tab with the caret in a tab-indented item's code indent", () => {
  // The run is written as spaces; the caret keeps its place in the code.
  it("keeps the caret before the code's own spaces", () => {
    expect(pressing("1. e\n  1.\t ‸   code", "Tab")).toBe("1. e\n   1.     ‸   code");
  });
});

describe("Shift-Tab numbering an item narrower past a tab, a block after it", () => {
  // The text cannot keep its column, and moving it would bring the
  // block after the item under it: the item keeps its number.
  it("keeps the number", () => {
    const doc = "«  2. e\n   007.\tc\n       code\n\n    p»";
    expectCodeKept(doc, SHIFT_TAB);
    expect(html(pressing(doc, SHIFT_TAB))).toBe(html(doc));
  });
});

describe("Shift-Tab at the margin on an item before its list's last", () => {
  // The line after the list follows the last item, never this one.
  it("moves without keeping that line out", () => {
    expect(pressing("1. a\n  2. b‸\n100.\tc\n\n      e", SHIFT_TAB)).toBe("1. a\n2. b‸\n100.\tc\n\n      e");
    expect(pressing(" - b‸\n-\tc\n\n   e", SHIFT_TAB)).toBe("- b‸\n-\tc\n\n   e");
    expect(pressing(" 1. b‸\n2.\tc\n\n   e", SHIFT_TAB)).toBe("1. b‸\n2.\tc\n\n   e");
  });
});

describe("Shift-Tab on an item ending in a sub-list, the parent's content after", () => {
  // The content comes under the moved item's text, short of its sub-list's.
  it("keeps the content out of the sub-list", () => {
    expect(pressing("- a\n  1) - x‸\n\n    p", SHIFT_TAB)).toBe("- a\n1) - x‸\n\n    p");
    expect(pressing("- a\n  1) - x‸\n    * c", SHIFT_TAB)).toBe("- a\n1) - x‸\n    * c");
  });
});

describe("Shift-Tab over a selection whose later sibling carries the line after", () => {
  // That sibling moves too, and keeps the line after the list out itself.
  it("moves the empty item and its content", () => {
    const doc = "«   *\n     *    d2\n\n     after0\n  * c2\n\n  tail»";
    expectCodeKept(doc, SHIFT_TAB);
    expect(pressing(doc, SHIFT_TAB)).toBe("«*\n  *    d2\n\n  after0\n*  c2\n\n  tail»");
  });
});

describe("Shift-Tab leaving a sibling under the moved item's paragraph", () => {
  // The sibling must start its list at 1 there; where it cannot take 1 as
  // it stands, the key does nothing.
  it("does nothing where the sibling cannot take 1", () => {
    for (const doc of [
      "-  d2\n\n   100) f1‸\n   101)   b2\ntail",
      "- d2\n\n  100) a‸\n  101) \tb",
      "- d2\n\n  1000) a‸\n  1001) \tb",
      "1. d2\n\n   1000) a0‸\n   1001) \t1. y1",
      "- d2\n\n   1000) a‸\n   1001)   b\n   1002) \tc",
    ]) expect(pressing(doc, SHIFT_TAB), doc).toBe(doc);
  });
});

describe("Shift-Tab numbering a list joined after the item", () => {
  // A number of another width keeps what the item's further lines read.
  it("keeps the joined items' further lines", () => {
    for (const doc of [
      "- a\n\n  9. b‸\n1. c\n\n   more",
      "- a\n\n  9. b‸\n1. c\n   - d",
      "- a\n\n  1. b‸\n10000.   c\n\n         more",
      "- a\n\n  1. b‸\n10000.   c\n         - s",
      "- a\n\n  1. b‸\n1000.   c\n\n            code",
      " 2)  d2\n\n      9‸9. a0\n      100.   a3\n           ```3\ntail",
    ]) {
      expectCodeKept(doc, SHIFT_TAB);
      expectItemsKept(doc, SHIFT_TAB);
    }
  });
});

describe("Shift-Tab on a sub-item of a margin item that stays", () => {
  // The parent's content after the sub-item goes under its text, selected
  // or not: only items move themselves.
  it("keeps the parent's paragraph a paragraph", () => {
    for (const doc of ["«   *\n     *    d2\n\n     after0»\n  * c2\n\n  tail", "«   *\n     *    d2»\n\n     after0\n  * c2\n\n  tail"]) {
      expectCodeKept(doc, SHIFT_TAB);
    }
  });
});

describe("Shift-Tab where siblings come under the item and code follows", () => {
  // The parent's code stays code: it cannot reach into the siblings' text.
  it("keeps the code a code block", () => {
    for (const doc of ["* a\n   1.  b‸\n   3.\tc\n\n      code", "10. w1\n ‸     1. w2\n         1. w3\n\n        w7"]) {
      expectCodeKept(doc, SHIFT_TAB);
    }
  });
});

describe("Shift-Tab on an item whose siblings sit 3 and 4 columns in", () => {
  // Both siblings stay items.
  it("keeps every item", () => {
    expectItemsKept("*\ta\n      1. b‸\n       1. c\n      2. d", SHIFT_TAB);
  });
});

describe("Shift-Tab inside a quote written without the space after >", () => {
  // The moved line keeps the space the quote's content starts after, as
  // the lines of its sub-list do.
  it("keeps the sub-items nested", () => {
    const doc = ">* w1\n>  w2\n>     1.‸ w3\n>        1) w4";
    expect(pressing(doc, SHIFT_TAB)).toBe(">* w1\n>  w2\n> 1.‸ w3\n>    1) w4");
    expect(html(pressing(doc, SHIFT_TAB)).replace(/\n/g, "")).toContain("<ol><li>w3<ol><li>w4</li></ol></li></ol>");
  });
});

describe("Shift-Tab where the parent's later content is a quote", () => {
  // The quote's own `>` is its first text, not indent.
  it("keeps the quote a quote", () => {
    for (const doc of ["- w1\n  1.‸   w3\n       - w4\n  > w6", "* w1\n ‸    1)   w2\n          - w4\n  > w7"]) {
      expect(html(pressing(doc, SHIFT_TAB)).includes("<blockquote>"), doc).toBe(true);
    }
  });
});

describe("Shift-Tab in a quote whose parent line has no space after >", () => {
  // The parent's later lines move by the difference in content columns.
  it("keeps the paragraph a paragraph", () => {
    for (const doc of [">2. w1\n>     1. w3‸\n>\n>       w8", ">9. w1\n>  ‸   1) w2\n>\n>       w3"]) expectCodeKept(doc, SHIFT_TAB);
  });
});

describe("Shift-Tab where a sibling left under the item would land in its sub-list", () => {
  // A sibling that stays reaches the text of the item's closing sub-list:
  // it moves to the item's column instead, or its lazy lines would change.
  it("keeps the sibling's lazy lines lazy", () => {
    for (const doc of ["7.  w1\n      1.‸ w2\n         1) w3\n      2.  w7\n         ```\n         w10", "> 7.  w1\n>      1.‸ w2\n>         1) w3\n>      2.  w7\n>         ```\n>         w10"]) {
      expect(html(pressing(doc, SHIFT_TAB)).replace(/\n/g, ""), doc).not.toContain("<pre>");
    }
  });
});

describe("Shift-Tab leaving a sibling under the item, its lazy fence close to the new text", () => {
  // Left where it stands, the sibling's lazy lines would sit closer to the
  // item's text than four columns and open a fence: the key does nothing.
  it("does nothing", () => {
    const doc = ">98. w1\n>  ‸    1.\tw2\n>       2.\tw5\n>         ```\n>         w6\n>         ```";
    expect(pressing(doc, SHIFT_TAB)).toBe(doc);
  });
});

describe("Tab and Shift-Tab where a line of the item omits the space after >", () => {
  // A line `>>` stands one column left of `> >` and is still not lazy.
  it("keeps a sub-item and a fence where they were", () => {
    expect(html(pressing("> > - w1\n> > - w2‸\n>>   - w3", "Tab")).replace(/\n/g, "")).toContain("<li>w2<ul><li>w3</li></ul></li>");
    expectCodeKept("> >1) w1\n> >    - «w2»\n>>      ```\n>>      code\n>>      ```", SHIFT_TAB);
  });
});

describe("The closing fence a key adds", () => {
  // It stands as far into the item as the fence it closes.
  it("closes a fence opened after a second marker at that fence's column", () => {
    const doc = "- a\n  - - ~~~‸\n   x\n\n    y";
    expectCodeKept(doc, SHIFT_TAB);
  });

  it("closes a fence in a quote written without the space after >", () => {
    expectCodeKept(">-  ```\n>    x\n>‸-\n>- b", "Tab");
  });
});

describe("Shift-Tab where the parent's later quote would join a quote in the sub-list", () => {
  // The quote after the list stands at the text of the item's closing
  // sub-list: it moves short of it, or its lines join the sub-list's quote.
  it("keeps the two quotes apart", () => {
    const doc = "- w4\n  ‸   - 1.  w12\n       3. w16\n     - - w19\n       > w21\n    > w22";
    expect(html(pressing(doc, SHIFT_TAB)).replace(/\n/g, "")).not.toContain("w21 w22");
    expect(html(pressing(doc, SHIFT_TAB)).replace(/\n/g, "")).toContain("<blockquote><p>w22</p></blockquote>");
  });
});

describe("Shift-Tab on a selection where an item stays and the parent has later quotes", () => {
  // The selected sub-list that cannot move does not take the content after it.
  it("keeps the quotes in their items", () => {
    const doc = "- - w1\n\n    «1.\n    - >a»\n    >b\n   >c";
    expect(html(pressing(doc, SHIFT_TAB)).replace(/\n/g, "")).not.toContain("<p>bc</p>");
  });
});

describe("Leaving an empty item whose later list holds code, and a quote follows", () => {
  // The list moves left to the margin; the quote after it would join it.
  it("does nothing", () => {
    const doc = "1. 1. a\n  ‸ 2.\n\n   - ```\n     x\n  >q1\n     >q2";
    expect(pressing(doc, SHIFT_TAB)).toBe(doc);
    expect(pressing(doc, "Enter")).toBe(doc);
  });
});

describe("Shift-Tab on a selection where one item cannot keep its reading", () => {
  // The others do not move without it: what stands between them would read differently.
  it("does nothing", () => {
    const doc = "- 1. a\n  2«.\n  3. > x\n     >»\n   >> y\n\n     z";
    expect(pressing(doc, SHIFT_TAB)).toBe(doc);
  });
});

describe("Shift-Tab and Enter where the parent's later quote follows a blank > line", () => {
  // The later line is measured against the parent's marker line, not the blank line before it.
  it("keeps the quote a quote", () => {
    expectCodeKept("> * w1\n>   * w2\n>\n>     *‸\n>\n>     > w6\n", SHIFT_TAB);
    expectCodeKept("> * a\n>\n>   * ‸\n>\n>   > q\n> * c\n", "Enter");
    expectCodeKept("> - 1. x\n>   2.‸ w2\n>\n>   >w3\n", SHIFT_TAB);
  });
});

describe("The closing fence added where the opening fence does not move", () => {
  // The closer stands where the opener does: here it stays in the quote's item.
  it("keeps the next item a list item", () => {
    const doc = ">   - - w6\n>     -‸\n>\n>     ```\n>   - w9\n";
    expect(items(pressing(doc, SHIFT_TAB))).toBe(items(doc));
  });
});

describe("a quote after a marker that is not the line's first mark", () => {
  it("keeps the code after an item moving out of a quote in an item", () => {
    for (const doc of ["- > 1. ## a\n  >    2.  ‸b\n  >\n  >     w8", "1. > - a\n   >   - ‸b\n   >\n   >     w8"]) expectCodeKept(doc, SHIFT_TAB);
  });
});

describe("a tab after a quote's mark, as an item's further lines move with it", () => {
  it("keeps the sub-list under the item", () => {
    expectItemsKept(">\t- a\n>\t- b‸\n>     1. w5", "Tab");
    expectItemsKept(">\t- a\n>\t  - b‸\n>       1. w5", SHIFT_TAB);
    expectItemsKept("  >\t- a\n  >\t  - b‸\n  >     1. w5", SHIFT_TAB);
  });
});

describe("a tab after a quote's mark on a line that moves", () => {
  it("keeps the quote's text a paragraph", () => {
    expectCodeKept("- w1\n  - w2‸\n    > \tq", SHIFT_TAB);
    expectCodeKept("1. a\n2. ‸c\n   > \tq\n3. d", "Tab");
    expectCodeKept("-  a\n   - b‸\n   > \tq", SHIFT_TAB);
    expectCodeKept("- a\n  -  b‸\n  > \tq", SHIFT_TAB);
  });
});

describe("several tabs after a quote's mark on a line that moves", () => {
  it("keeps the code and the fence content as they read", () => {
    expectCodeKept("- a\n- b‸\n  >\t\tc", "Tab");
    expectCodeKept("- a\n- b‸\n  > 1. ```\n  >\t\tw9\n  >    ```", "Tab");
  });
});

