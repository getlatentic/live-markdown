// @vitest-environment jsdom
// interaction-spec §8.2c–§8.2d — Backspace at the start of a heading or a list
// item, where the line stays part of what is above it.
import { afterEach, describe, expect, it } from "vitest";

import { visibleBackspace } from "../interaction/deleteNormalizer";
import { caret, destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { armedTable, armedTableField } from "../table/tableArmed";
import { marked, mount, press, unmount } from "./drive";
import { tableField } from "../table/tableField";

/** Press Backspace once per expected document, checking each in turn. */
function presses(doc: string, at: string, ...expected: string[]): ReturnType<typeof makeEditor> {
  const view = makeEditor(doc, doc.lastIndexOf(at));
  for (const next of expected) {
    visibleBackspace(view);
    expect(text(view)).toBe(next);
  }
  return view;
}

describe("a list item's marker becomes indentation inside the list (§8.2d)", () => {
  afterEach(destroyEditors);

  it("bullet: the marker, then the indentation, then the join", () => {
    presses("- one\n- two", "two", "- one\n  two", "- one\ntwo", "- onetwo");
  });

  it("leaves the caret in front of the text after each press", () => {
    const doc = "- one\n- two";
    const view = makeEditor(doc, doc.indexOf("two"));
    visibleBackspace(view);
    expect(caret(view)).toBe("- one\n  ".length);
    visibleBackspace(view);
    expect(caret(view)).toBe("- one\n".length);
  });

  it("number: the indentation is as wide as the number was", () => {
    presses("10. one\n11. two", "two", "10. one\n    two", "10. one\ntwo");
  });

  it("task: the text lines up under the checkbox", () => {
    presses("- [ ] one\n- [x] two", "two", "- [ ] one\n  two", "- [ ] one\ntwo");
  });

  it("an item after an empty line stays in the item above as its own paragraph", () => {
    presses("- one\n\n- two", "two", "- one\n\n  two", "- one\n\ntwo");
  });

  it("the items below count on from the item above", () => {
    presses("1. one\n2. two\n3. three", "two", "1. one\n   two\n2. three");
  });

  it("the first item of a list has no item to stay in: the marker goes", () => {
    presses("- one\n- two", "one", "one\n- two");
    presses("para\n\n- one", "one", "para\n\none");
  });

  it("never leaves text indented far enough to read as code", () => {
    presses("- one\n\n100000. two", "two", "- one\n\ntwo");
  });

  it("a caret inside the indentation takes all of it", () => {
    const doc = "- one\n    two";
    const view = makeEditor(doc, doc.indexOf("two") - 2);
    visibleBackspace(view);
    expect(text(view)).toBe("- one\ntwo");
  });

  it("indentation outside a list is plain spaces, taken one at a time", () => {
    presses("para\n  two", "two", "para\n two");
  });

  it("code inside an item keeps its indentation", () => {
    const doc = "- one\n\n      code";
    presses(doc, "code", "- one\n\n     code");
  });
});

describe("a heading below text joins it in one press (§8.2c)", () => {
  afterEach(destroyEditors);

  it("takes the style of the line it joins", () => {
    presses("- item\n## Opening", "Opening", "- itemOpening");
    presses("# Title\n## Opening", "Opening", "# TitleOpening");
  });

  it("keeps bold at its start whole", () => {
    presses("Intro\n## **Opening** slide", "Opening", "Intro**Opening** slide");
  });

  it("inside a quote, joins the quoted line above", () => {
    presses("> Intro\n> ## Opening", "Opening", "> IntroOpening");
  });

  it("on the first line, turns into plain text", () => {
    presses("## Opening", "Opening", "Opening");
  });

  it("below a code block, moves the caret into the block and changes nothing", () => {
    const doc = "```\ncode\n```\n## Opening";
    const view = presses(doc, "Opening", doc);
    expect(caret(view)).toBe(doc.indexOf("code") + "code".length);
  });

  it("below a table, puts the caret at the table's end and changes nothing", () => {
    const table = "| A | B |\n| --- | --- |\n| 1 | 2 |";
    const doc = `${table}\n## Opening`;
    const view = makeEditor(doc, doc.indexOf("Opening"), [tableField, armedTableField]);
    visibleBackspace(view);
    expect(text(view)).toBe(doc);
    expect(caret(view)).toBe(table.length);
  });
});

describe("Backspace at the start of a line directly under a table", () => {
  it("parks at the table instead of joining the line to its last row", () => {
    const view = mount("| a | b |\n|---|---|\n| 1 | 2 |\n‸w");
    try {
      press(view, "Backspace");
      expect(marked(view)).toBe("| a | b |\n|---|---|\n| 1 | 2 |‸\nw");
      expect(armedTable(view.state)).toEqual({ from: 0, edge: "end" });
    } finally {
      unmount(view);
    }
  });
});

describe("Backspace with the caret at a table's end it was not parked at", () => {
  it("parks first, and takes the table only on the next press", () => {
    const view = mount("| a | b |\n|---|---|\n| 1 | 2 |\n| 3 |‸");
    try {
      press(view, "Backspace");
      expect(marked(view)).toBe("| a | b |\n|---|---|\n| 1 | 2 |\n| 3 |‸");
      expect(armedTable(view.state)).toEqual({ from: 0, edge: "end" });
      press(view, "Backspace");
      expect(marked(view)).toBe("‸");
    } finally {
      unmount(view);
    }
  });
});

describe("Backspace at the start edge of a table in a list item", () => {
  it("leaves the table's source alone", () => {
    const view = mount("- x‸\n\n  | a | b |\n  |---|---|\n  | 1 | 2 |");
    try {
      press(view, "Delete");
      press(view, "Backspace");
      expect(marked(view)).not.toContain("\n| a | b |");
      expect(marked(view).replace("‸", "")).toContain("\n  | a | b |\n  |---|---|\n  | 1 | 2 |");
    } finally {
      unmount(view);
    }
  });
});

function pressing(doc: string, ...keys: string[]): string {
  const view = mount(doc);
  try {
    for (const key of keys) press(view, key);
    return marked(view);
  } finally {
    unmount(view);
  }
}

describe("no key joins text into a table, or a table into text", () => {
  it("Backspace under a quoted table with an empty quote line between parks at the table", () => {
    expect(pressing("> | a | b |\n> |---|---|\n> | 1 | 2 |\n>\n> ‸w", "Backspace")).toBe("> | a | b |\n> |---|---|\n> | 1 | 2 |‸\n>\n> w");
  });

  it("Delete above a quoted table parks at it", () => {
    expect(pressing("> w‸\n> | a | b |\n> |---|---|\n> | 1 | 2 |", "Delete")).toBe("> w\n> ‸| a | b |\n> |---|---|\n> | 1 | 2 |");
  });

  it("Delete at a table's end leaves the line below a line", () => {
    expect(pressing("| a | b |\n|---|---|\n| 1 | 2 |\n‸w", "Backspace", "Delete")).toBe("| a | b |\n|---|---|\n| 1 | 2 |‸\nw");
  });

  it("Backspace at a table's start leaves the line above a line", () => {
    expect(pressing("w‸\n| a | b |\n|---|---|\n| 1 | 2 |", "Delete", "Backspace")).toBe("w\n‸| a | b |\n|---|---|\n| 1 | 2 |");
  });
});

describe("Backspace at the start of a table's header", () => {
  it("leaves the table where it is when the header is indented or quoted", () => {
    expect(pressing("- x\n  ‸| a | b |\n  |---|---|\n  | 1 | 2 |", "Backspace")).toBe("- x\n  ‸| a | b |\n  |---|---|\n  | 1 | 2 |");
    expect(pressing("1. x\n   ‸| a | b |\n   |---|---|\n   | 1 | 2 |", "Backspace")).toBe("1. x\n   ‸| a | b |\n   |---|---|\n   | 1 | 2 |");
    expect(pressing("> - x\n>   ‸| a | b |\n>   |---|---|\n>   | 1 | 2 |", "Backspace")).toBe("> - x\n>   ‸| a | b |\n>   |---|---|\n>   | 1 | 2 |");
  });

  it("closes an empty line above it", () => {
    expect(pressing("x\n\n‸| a | b |\n|---|---|\n| 1 | 2 |", "Backspace")).toBe("x\n‸| a | b |\n|---|---|\n| 1 | 2 |");
    expect(pressing("- x\n\n  ‸| a | b |\n  |---|---|\n  | 1 | 2 |", "Backspace")).toBe("- x\n  ‸| a | b |\n  |---|---|\n  | 1 | 2 |");
    expect(pressing("> x\n>\n> ‸| a | b |\n> |---|---|\n> | 1 | 2 |", "Backspace")).toBe("> x\n> ‸| a | b |\n> |---|---|\n> | 1 | 2 |");
  });
});

describe("Backspace in a quote under a table outside it", () => {
  it("joins the quote's lines, as the table is not in the quote", () => {
    expect(pressing("| a | b |\n|---|---|\n| 1 | 2 |\n>\n> ‸w", "Backspace")).toBe("| a | b |\n|---|---|\n| 1 | 2 |\n>‸w");
  });
});

describe("Backspace at the start of a line in a nested quote", () => {
  it("joins the line above, as in a quote one deep", () => {
    expect(pressing("> > x\n> > ‸w", "Backspace")).toBe("> > x‸w");
    expect(pressing("> > x\n> >\n> > ‸w", "Backspace")).toBe("> > x\n> >‸w");
  });

  it("parks at a table across an empty line of the quote", () => {
    expect(pressing("> > | a | b |\n> > |---|---|\n> > | 1 | 2 |\n> >\n> > ‸w", "Backspace")).toBe("> > | a | b |\n> > |---|---|\n> > | 1 | 2 |‸\n> >\n> > w");
  });
});

describe("Backspace after a `>` that is code, not a quote mark", () => {
  it("deletes one character", () => {
    expect(pressing("```\nx\n> ‸foo\n```", "Backspace")).toBe("```\nx\n>‸foo\n```");
    expect(pressing("```\nx\n> > ‸foo\n```", "Backspace")).toBe("```\nx\n> >‸foo\n```");
    expect(pressing("para\n\n    x\n    > ‸foo", "Backspace")).toBe("para\n\n    x\n    >‸foo");
    expect(pressing("<div>\nx\n> ‸y\n</div>", "Backspace")).toBe("<div>\nx\n>‸y\n</div>");
    expect(pressing("> ```\n> x\n> > ‸y\n> ```", "Backspace")).toBe("> ```\n> x\n> >‸y\n> ```");
    expect(pressing("> para\n>\n>     code\n>     > ‸y", "Backspace")).toBe("> para\n>\n>     code\n>     >‸y");
  });
});

describe("Delete beside a table with an empty line between", () => {
  const TABLE = "| a | b |\n|---|---|\n| 1 | 2 |";

  it("closes the empty line above a table, and parks at a table right below", () => {
    expect(pressing(`x‸\n\n${TABLE}`, "Delete")).toBe(`x‸\n${TABLE}`);
    expect(pressing(`x‸\n${TABLE}`, "Delete")).toBe(`x\n‸${TABLE}`);
  });

  it("keeps the empty line that holds text off a table's last row", () => {
    expect(pressing(`${TABLE}‸\n\nx`, "Delete")).toBe(`${TABLE}‸\n\nx`);
    expect(pressing(`${TABLE}‸\n\n\nx`, "Delete")).toBe(`${TABLE}‸\n\nx`);
  });
});

describe("Backspace among a quoted line's own spaces", () => {
  // Only a caret at the end of the quote marks is at the line's start;
  // spaces after them are the line's own, as on a line with no quote.
  it("deletes one space", () => {
    expect(pressing("> para\n>\n>     a\n>     ‸b", "Backspace")).toBe("> para\n>\n>     a\n>    ‸b");
    expect(pressing("> ```\n> x\n>   ‸y\n> ```", "Backspace")).toBe("> ```\n> x\n>  ‸y\n> ```");
    expect(pressing("> > ```\n> > x\n> >   ‸y\n> > ```", "Backspace")).toBe("> > ```\n> > x\n> >  ‸y\n> > ```");
    expect(pressing("> a\n>   ‸b", "Backspace")).toBe("> a\n>  ‸b");
  });
});

describe("closing an empty line between text and a table", () => {
  const TABLE = "| a | b |\n|---|---|\n| 1 | 2 |";

  // Text outside the table's quote or list item would take the header in
  // as a lazy line, so the empty line stays.
  it("keeps the empty line when the text is in another container", () => {
    expect(pressing(`> x‸\n\n${TABLE}`, "Delete")).toBe(`> x‸\n\n${TABLE}`);
    expect(pressing(`- x‸\n\n${TABLE}`, "Delete")).toBe(`- x‸\n\n${TABLE}`);
    expect(pressing(`> x\n>\n‸${TABLE}`, "Backspace")).toBe(`> x\n>\n‸${TABLE}`);
    expect(pressing(`> x\n\n‸${TABLE}`, "Backspace")).toBe(`> x\n\n‸${TABLE}`);
    expect(pressing(`- x\n\n‸${TABLE}`, "Backspace")).toBe(`- x\n\n‸${TABLE}`);
    expect(pressing(`${TABLE}\n\n‸| c |\n|---|\n| 3 |`, "Backspace")).toBe(`${TABLE}\n\n‸| c |\n|---|\n| 3 |`);
  });

  it("closes it when the text is a paragraph or heading beside the table", () => {
    expect(pressing(`# h‸\n\n${TABLE}`, "Delete")).toBe(`# h‸\n${TABLE}`);
    expect(pressing(`> x\n>\n> ‸| a | b |\n> |---|---|`, "Backspace")).toBe(`> x\n> ‸| a | b |\n> |---|---|`);
  });
});

describe("Delete keeps text off a table's last row", () => {
  const TABLE = "| a | b |\n|---|---|\n| 1 | 2 |";

  it("on the empty line under the table", () => {
    expect(pressing(`${TABLE}\n‸\nx`, "Delete")).toBe(`${TABLE}\n‸\nx`);
    expect(pressing(`${TABLE}\n‸\n\nx`, "Delete")).toBe(`${TABLE}\n‸\nx`);
  });

  it("above a header written after a list marker", () => {
    expect(pressing("x‸\n- | a | b |\n  |---|---|\n  | 1 | 2 |", "Delete")).toBe("x‸\n- | a | b |\n  |---|---|\n  | 1 | 2 |");
  });
});

describe("closing the empty line under a table above a block that is no row", () => {
  const TABLE = "| a | b |\n|---|---|\n| 1 | 2 |";

  // A rule, a heading, a list or a quote under a table stays its own block.
  it("closes it", () => {
    expect(pressing(`${TABLE}\n\n‸---`, "Backspace")).toBe(`${TABLE}\n‸---`);
    expect(pressing(`${TABLE}\n‸\n---`, "Delete")).toBe(`${TABLE}\n‸---`);
    expect(pressing(`${TABLE}‸\n\n- x`, "Delete")).toBe(`${TABLE}‸\n- x`);
  });

  // Delete from the empty line takes the next line's marker with the join,
  // which leaves its text a paragraph.
  it("keeps it when the join leaves the block's text a paragraph", () => {
    expect(pressing(`${TABLE}\n‸\n- x`, "Delete")).toBe(`${TABLE}\n‸\n- x`);
  });
});

describe("Backspace before an indented table's indent", () => {
  it("leaves the table where it is, as at the table itself", () => {
    expect(pressing("- x\n\n  - y\n\n‸  | a | b |\n  |---|---|\n  | 1 | 2 |", "Backspace")).toBe("- x\n\n  - y\n\n‸  | a | b |\n  |---|---|\n  | 1 | 2 |");
    expect(pressing("> - y\n>\n‸> | a | b |\n> |---|---|", "Backspace")).toBe("> - y\n>\n‸> | a | b |\n> |---|---|");
  });
});

describe("lines that GitHub reads as rows under a table", () => {
  const TABLE = "| a | b |\n|---|---|\n| 1 | 2 |";

  it("stay off it: inline HTML, a link reference", () => {
    for (const line of ["<span>x</span>", "[x]: /u"]) {
      expect(pressing(`${TABLE}‸\n\n${line}`, "Delete"), line).toBe(`${TABLE}‸\n\n${line}`);
      expect(pressing(`${TABLE}\n‸\n${line}`, "Delete"), line).toBe(`${TABLE}\n‸\n${line}`);
    }
  });

  it("join as blocks of their own: an HTML block or comment ends a table", () => {
    for (const line of ["<div>x</div>", "<pre>x</pre>", "<!-- c -->", "<x-custom>"]) {
      expect(pressing(`${TABLE}‸\n\n${line}`, "Delete"), line).toBe(`${TABLE}‸\n${line}`);
    }
  });
});

describe("Backspace at the start of a line of quoted code", () => {
  it("joins the code lines, as outside a quote", () => {
    expect(pressing("> ```\n> code\n> ‸more\n> ```", "Backspace")).toBe("> ```\n> code‸more\n> ```");
    expect(pressing("> ```\n> code‸\n> more\n> ```", "Delete")).toBe("> ```\n> code‸more\n> ```");
    expect(pressing("```\ncode\n‸  more\n```", "Backspace")).toBe("```\ncode‸  more\n```");
  });
});

describe("joining lines of code inside a quote or a list item", () => {
  // The lower line loses its container's prefix; spaces past it are code,
  // an indented block's four columns included.
  it("takes the container's indent with the line break", () => {
    expect(pressing("> - ```\n>   x‸\n>   y\n>   ```", "Delete")).toBe("> - ```\n>   x‸y\n>   ```");
    expect(pressing("> - ```\n>   x\n> ‸  y\n>   ```", "Backspace")).toBe("> - ```\n>   x‸y\n>   ```");
    expect(pressing(">  ```\n>  x‸\n>  y\n>  ```", "Delete")).toBe(">  ```\n>  x‸y\n>  ```");
    expect(pressing("- a\n\n  - ```\n    x‸\n    y\n    ```", "Delete")).toBe("- a\n\n  - ```\n    x‸y\n    ```");
  });

  it("keeps the spaces that are code", () => {
    expect(pressing("- a\n\n  ```\n   x‸\n   y\n  ```", "Delete")).toBe("- a\n\n  ```\n   x‸ y\n  ```");
    expect(pressing(">     x‸\n>     y", "Delete")).toBe(">     x‸    y");
    expect(pressing("    x‸\n    y", "Delete")).toBe("    x‸    y");
  });

  it("joins at the start of a list item's code line, as outside a list", () => {
    expect(pressing("- ```\n  x\n  ‸y\n  ```", "Backspace")).toBe("- ```\n  x‸y\n  ```");
    expect(pressing("> - ```\n>   x\n>   ‸y\n>   ```", "Backspace")).toBe("> - ```\n>   x‸y\n>   ```");
    expect(pressing("```\nx\n  ‸y\n```", "Backspace")).toBe("```\nx\n ‸y\n```");
  });

  // A tab that spans the item's indent and the code is the indent's in part.
  it("takes one column of code from a tab that spans the indent", () => {
    expect(pressing("- ```\n  a\n\t‸b\n  ```\n\nafter", "Backspace")).toBe("- ```\n  a\n   ‸b\n  ```\n\nafter");
    expect(pressing("- ```\n  a\n\t\t‸b\n  ```", "Backspace")).toBe("- ```\n  a\n\t‸b\n  ```");
  });
});

describe("Delete in front of an opening fence", () => {
  // Joined onto the fence, the first code line would become its info
  // string. The caret steps into the code, as from the fence's own line.
  it("steps into the code", () => {
    expect(pressing("‸```\nx\n```", "Delete")).toBe("```\n‸x\n```");
    expect(pressing("‸> ```\n> x\n> ```", "Delete")).toBe("> ```\n> ‸x\n> ```");
    expect(pressing("- ‸```\n  x\n  ```", "Delete")).toBe("- ```\n  ‸x\n  ```");
    expect(pressing("> ```‸\n> x\n> ```", "Delete")).toBe("> ```\n> ‸x\n> ```");
  });
});

describe("Backspace at an ordered item's text under the item above, with items below", () => {
  // Every item below counts on; a list that repeats one number keeps it;
  // a narrower number keeps the text where it stands.
  it("numbers them all", () => {
    expect(pressing("1. a\n2. ‸b\n3. c\n4. d\n5. e", "Backspace")).toBe("1. a\n   ‸b\n2. c\n3. d\n4. e");
    expect(pressing("> 1. a\n> 2. ‸b\n> 3. c\n> 4. d", "Backspace")).toBe("> 1. a\n>    ‸b\n> 2. c\n> 3. d");
    expect(pressing("1. a\n1. ‸b\n1. c", "Backspace")).toBe("1. a\n   ‸b\n1. c");
    expect(pressing("8. a\n9. ‸b\n10. c\n    x", "Backspace")).toBe("8. a\n   ‸b\n9.  c\n    x");
  });

  // A first sub-item's text joins its parent's: the items after it stand
  // under that text and count from 1.
  it("numbers the items under the joined text from 1", () => {
    expect(pressing("- a\n  1. ‸b\n  2. c", "Backspace")).toBe("- a\n     ‸b\n  1. c");
  });
});

describe("Backspace at the first ordered item of a list", () => {
  // Its text becomes a paragraph: the items after it count from 1 under it.
  it("numbers the items after it from 1", () => {
    expect(pressing("1. ‸a\n2. b\n3. c", "Backspace")).toBe("‸a\n1. b\n2. c");
  });
});

describe("Backspace on an empty ordered item with a sub-list", () => {
  // Its sub-list joins the list above, counting on from it.
  it("counts the sub-list on from the list it joins", () => {
    expect(pressing("1. 1. a\n   2. x0\n2. ‸\n   1. y0\n   2. y1", "Backspace")).toBe("1. 1. a\n   2. x0\n‸\n   3. y0\n   4. y1");
    expect(pressing("> - 9. a\n> - ‸\n>   9. y0\n>   10. y1", "Backspace")).toBe("> - 9. a\n> ‸\n>   10. y0\n>   11. y1");
    expect(pressing("- a\n- ‸\n  1. y0\n  2. y1", "Backspace")).toBe("- a\n‸\n  1. y0\n  2. y1");
  });
});

describe("Backspace on an empty ordered item after another", () => {
  // The items after it stay in the list and count on from the one before.
  it("counts the items after it on", () => {
    expect(pressing("1. a\n2. ‸\n3. c\n4. d", "Backspace")).toBe("1. a\n‸\n2. c\n3. d");
    expect(pressing("> 1. a\n> 2. ‸\n> 3. c", "Backspace")).toBe("> 1. a\n> ‸\n> 2. c");
    expect(pressing("5. a\n6. b\n7. ‸\n8. c", "Backspace")).toBe("5. a\n6. b\n‸\n7. c");
    expect(pressing("1. a\n2. ‸\n   - y\n3. c", "Backspace")).toBe("1. a\n‸\n   - y\n2. c");
  });
});

describe("Backspace joining an item to the one above, numbers that only look repeated", () => {
  // One number written twice is a slip, not a list that repeats one number.
  it("counts on past a single duplicate", () => {
    expect(pressing("1. a\n2. ‸b\n2. c", "Backspace")).toBe("1. a\n   ‸b\n2. c");
    expect(pressing("3. a\n4. ‸b\n4. c\n5. d", "Backspace")).toBe("3. a\n   ‸b\n4. c\n5. d");
  });
});

describe("Backspace at a first sub-item's text with a sub-list of its own", () => {
  // The sub-list stays a list under the joined text, and the items below
  // join it.
  it("counts on from the sub-list the items below join", () => {
    expect(pressing("- a\n  1. ‸b\n     1. x\n  2. c\n  3. d", "Backspace")).toBe("- a\n     ‸b\n     1. x\n  2. c\n  3. d");
  });
});

describe("Backspace at the text of an item whose marker a tab follows", () => {
  // The tab is the marker's space: the marker becomes indentation and the
  // text keeps its column.
  it("turns the marker into indentation", () => {
    expect(pressing("- a\n-\t‸b", "Backspace")).toBe("- a\n \t‸b");
    expect(pressing("1.\t‸a", "Backspace")).toBe("‸a");
  });
});

describe("Backspace that leaves a long list right under paragraph text", () => {
  // The list starts at 1 under the text; its other items keep the rules,
  // so one that did not count on keeps its number.
  it("starts the list at 1", () => {
    expect(pressing("- ‸c\n1. h\n3. x\n4. y", "Backspace")).toBe("‸c\n1. h\n3. x\n4. y");
    expect(pressing("- ‸c\n2. h\n3. x\n4. y", "Backspace")).toBe("‸c\n1. h\n2. x\n3. y");
    expect(pressing("1) ‸c\n1. h\n3. x", "Backspace")).toBe("‸c\n1. h\n3. x");
  });
});

describe("Backspace on a list's empty first item, the list past an empty quote line", () => {
  // The list starts where it started, however far it goes.
  it("numbers the items after it from its start", () => {
    expect(pressing("> 3. ‸\n>\n> 4. t3\n> 5. u", "Backspace")).toBe("> ‸\n>\n> 3. t3\n> 4. u");
  });
});

describe("Backspace at a quoted item's text after an empty quote line", () => {
  // As after an empty line outside a quote: the text stays in the item
  // above where it can.
  it("turns the marker into indentation", () => {
    expect(pressing("> - a\n>\n> - ‸c", "Backspace")).toBe("> - a\n>\n>   ‸c");
    expect(pressing("> 3. a\n>\n> 4. ‸b\n>    1. x\n> 5. c", "Backspace")).toBe("> 3. a\n>\n>    ‸b\n>    1. x\n> 4. c");
    expect(pressing(">\n> - ‸c", "Backspace")).toBe(">\n> ‸c");
  });
});

describe("Backspace that turns a fence's closing line into an opening one", () => {
  // The line after the last fence would become code.
  it("does nothing", () => {
    expect(pressing("- [ ] ‸```\n```\n```\na", "Backspace")).toBe("- [ ] ‸```\n```\n```\na");
  });
});

describe("Backspace on an empty item whose sub-list joins a list that does not repeat", () => {
  it("counts the sub-list on, though it repeated a number", () => {
    expect(pressing("- a\n  1. x\n- ‸\n  1. y\n  1. z", "Backspace")).toBe("- a\n  1. x\n‸\n  2. y\n  3. z");
    expect(pressing("- a\n  1. x\n  1. w\n- ‸\n  1. y\n  1. z", "Backspace")).toBe("- a\n  1. x\n  1. w\n‸\n  1. y\n  1. z");
  });
});

describe("Backspace at a list's first item with a sub-list four columns past the paragraph", () => {
  // Four columns past the paragraph the sub-list would be more of it; its
  // marker comes in to three, which keeps it an item, and the items after
  // it count on from it.
  it("keeps the sub-list an item", () => {
    expect(pressing("10. ‸a\n    1. x\n11. b", "Backspace")).toBe("‸a\n   1. x\n2. b");
  });
});

describe("Backspace at a list's first item over a sub-list that cannot follow a paragraph", () => {
  // Only `1.` starts a list under paragraph text; the rest read as text.
  it("numbers the items after it as the paragraph leaves them", () => {
    expect(pressing("1. ‸a\n   3. x\n2. b", "Backspace")).toBe("‸a\n   1. x\n2. b");
    expect(pressing("1. ‸a\n   1.\n   2. y\n2. b", "Backspace")).toBe("‸a\n   1.\n   1. y\n2. b");
    expect(pressing("3. ‸b0\n   9. a0\n   10. a1\n   11. a2\n\n4. d1\n\n5. e", "Backspace")).toBe("‸b0\n   1. a0\n   2. a1\n   3. a2\n\n4. d1\n\n5. e");
  });
});

describe("Backspace at an item's text after an empty item or an empty line", () => {
  // The text becomes a paragraph, which ends the list: the items after it
  // begin a list of their own from 1.
  it("numbers the items after the paragraph from 1", () => {
    expect(pressing("1.\n\n2. ‸b\n3. c\n4. d", "Backspace")).toBe("1.\n\n‸b\n1. c\n2. d");
    expect(pressing("1. a\n2.\n\n   3. ‸b\n   4. c", "Backspace")).toBe("1. a\n2.\n\n   ‸b\n   1. c");
    expect(pressing("> 1.\n>\n> 2. ‸b\n> 3. c\n> 4. d", "Backspace")).toBe("> 1.\n>\n> ‸b\n> 1. c\n> 2. d");
  });

  // Its text joins the paragraph above as indentation, and the item after
  // joins the sub-list under it.
  it("counts on from the sub-list the items after it join", () => {
    expect(pressing("1. 2.\n\n   3. ‸b\n      1. x\n\n   3. c", "Backspace")).toBe("1. 2.\n\n      ‸b\n      1. x\n\n   2. c");
  });
});

describe("Backspace at an item's text whose sub-list joins the sub-list above", () => {
  it("counts the joined sub-list on", () => {
    expect(pressing("1. a\n   1. x\n2. ‸b\n   1. y", "Backspace")).toBe("1. a\n   1. x\n   ‸b\n   2. y");
  });

  // `3. y` is text under `b`, which an ordered item cannot interrupt in a
  // bullet list. Once `b` is more of `x`, a 3 there would start an item:
  // its marker is escaped, which shows as the same text.
  it("keeps text under the item text", () => {
    expect(pressing("- a\n  1. x\n* ‸b\n  3. y", "Backspace")).toBe("- a\n  1. x\n  ‸b\n  3\\. y");
  });
});

describe("Backspace at an item's start where the item under it would become code", () => {
  // Without the marker, the item after the empty line stands four columns
  // past the text: its marker comes in to three, which keeps it an item.
  it("keeps the item under it an item", () => {
    expect(pressing("1. ‸a\n\n    1. c", "Backspace")).toBe("‸a\n\n   1. c");
    expect(pressing("- ‸a\n\n    - c", "Backspace")).toBe("‸a\n\n   - c");
    expect(pressing("- 1. 1. ‸\n\n      2. b", "Backspace")).toBe("- 1. ‸\n\n   2. b");
  });

  it("takes a marker whose items stay items where they stand", () => {
    expect(pressing("1. ‸a\n\n   1. c", "Backspace")).toBe("‸a\n\n   1. c");
  });
});

describe("Backspace at the first item's start, the next item with lines under it", () => {
  // `1.` is as wide as `2.`, so the lines under the item stay where they are.
  it("numbers the next item 1", () => {
    expect(pressing("1. ‸a\n2. b\n   c", "Backspace")).toBe("‸a\n1. b\n   c");
    expect(pressing("1. ‸a\n2. b\n\n   c", "Backspace")).toBe("‸a\n1. b\n\n   c");
    expect(pressing("1. ‸b0\n2. d1\n   - a2\n3. a3", "Backspace")).toBe("‸b0\n1. d1\n   - a2\n2. a3");
    expect(pressing("> 1. ‸a\n> 2. b\n>    c\n> 3. d", "Backspace")).toBe("> ‸a\n> 1. b\n>    c\n> 2. d");
  });
});

describe("Backspace before an item that holds a quoted list", () => {
  it("leaves the quoted list's numbers", () => {
    expect(pressing("1. ‸a\n2. b\n   > 1. x\n   > 1. y", "Backspace")).toBe("‸a\n1. b\n   > 1. x\n   > 1. y");
  });

  it("does nothing where a quoted item would become code", () => {
    expect(pressing("- ‸a\n\n    > - c", "Backspace")).toBe("- ‸a\n\n    > - c");
  });
});

describe("Backspace or Enter above a list that starts under paragraph text", () => {
  // The key leaves the paragraph and the list under it alone: GitHub reads
  // `5. x` there as text, before the key and after it.
  it("leaves its numbers", () => {
    expect(pressing("1. a\n2. ‸b\n3. c\n4. d\n   5. x\n   6. y", "Backspace")).toBe("1. a\n   ‸b\n2. c\n3. d\n   5. x\n   6. y");
    expect(pressing("1. a\n2. b\n3. ‸\n4. d\n   5. x\n   6. y", "Enter")).toBe("1. a\n2. b\n\n‸\n3. d\n   5. x\n   6. y");
    expect(pressing("1. ‸a\n2. b\n   > t\n   > 5. x\n   > 6. y", "Backspace")).toBe("‸a\n1. b\n   > t\n   > 5. x\n   > 6. y");
  });

  it("starts a list at 1 where the key puts paragraph text above it", () => {
    expect(pressing("1. ‸a\n2. b", "Backspace")).toBe("‸a\n1. b");
  });
});

describe("Backspace that leaves an empty item right under paragraph text", () => {
  // GitHub reads an empty item there as more of the paragraph, so the item
  // after it starts a list of its own, at 1.
  it("does not count on from the empty item", () => {
    expect(pressing("1. a\n   - ‸c\n   5. \n   6. d", "Backspace")).toBe("1. a\n     ‸c\n   1. \n   1. d");
  });
});

describe("A key whose restored item keeps a later item out of code", () => {
  // Before `c` is restored, `2. y` past the empty line is code; once it is,
  // `2. y` is in `c`'s sub-list. The key goes ahead.
  it("takes the marker", () => {
    expect(pressing("a\n\n10. ‸b\n11. c\n    1. x\n\n    2. y", "Backspace")).toBe("a\n\n‸b\n1.  c\n    1. x\n\n    2. y");
    expect(pressing("100. c\n5.‸\n   ex\n   10. hx\n\n        9. g", "Enter")).toBe("100. c\n\n‸\n   ex\n   1.  hx\n\n        9. g");
  });
});

describe("Backspace that leaves items GitHub reads as text under paragraph text", () => {
  // An item whose first line is empty cannot interrupt a paragraph; the
  // first item after such a run starts the list, at 1.
  it("starts the list at the first item with text", () => {
    expect(pressing("1. a\n   - ‸c\n   5.\n   6.\n   7. d\n   8. e", "Backspace")).toBe("1. a\n     ‸c\n   1.\n   1.\n   1. d\n   2. e");
    expect(pressing("1. a\n   - ‸c\n   5.\n      t\n   6. d\n   7. e", "Backspace")).toBe("1. a\n     ‸c\n   1.\n      t\n   1. d\n   2. e");
    expect(pressing("1. a\n   - ‸c\n   5.\n   6) d\n   7) e", "Backspace")).toBe("1. a\n     ‸c\n   1.\n   1) d\n   2) e");
    expect(pressing("1. a\n   * ‸c\n   *\n   5. d\n   6. e", "Backspace")).toBe("1. a\n     ‸c\n   *\n   1. d\n   2. e");
  });

  it("leaves such a run the edit does not reach", () => {
    expect(pressing("1. a\n2. ‸b\n3. c\n   text\n   5.\n   6. d", "Backspace")).toBe("1. a\n   ‸b\n2. c\n   text\n   5.\n   6. d");
  });
});

describe("A long run of empty items above the list a key numbers", () => {
  // Each empty item reads as more of the text above it; the run is read
  // without a call per item.
  it("is read whatever its length", () => {
    const run = "   *\n".repeat(6000);
    const out = pressing(`1. x\n2. ‸a\n   * b\n${run}   5. c`, "Backspace");
    expect(out.endsWith(`   * b\n${run}   5. c`)).toBe(true);
  });
});

describe("Backspace that leaves an item past an empty bullet as text", () => {
  // GitHub reads `*` under text as more of it, so `6. d` joins the text
  // once `a` does: it takes 1, which starts a list there.
  it("restores the item", () => {
    expect(pressing("1. ‸a\nt\n*\n6. d", "Backspace")).toBe("‸a\nt\n*\n1. d");
  });
});

describe("Delete at the end of an item that joins the list below it", () => {
  // Joining `- b` into `a` leaves `1. c` the second item of `a`'s list.
  it("counts the items after it on", () => {
    expect(pressing("1. a‸\n- b\n1. c", "Delete")).toBe("1. a‸b\n2. c");
  });
});

describe("Enter on an empty item whose leaving would turn the item under it into code", () => {
  // 8.2e: the key does not take the marker. Enter is still the list's key.
  it("does nothing", () => {
    expect(pressing("1. ‸\n      3. f", "Enter")).toBe("1. ‸\n      3. f");
    expect(pressing("1. ‸\n      - f", "Enter")).toBe("1. ‸\n      - f");
  });
});

describe("Enter on an empty last item whose leaving would take the text after it into the item above", () => {
  // Without the empty item, the indented paragraph past the blank line
  // would be more of the item above: the key does nothing.
  it("does nothing", () => {
    expect(pressing("- d\n-‸\n\n  para", "Enter")).toBe("- d\n-‸\n\n  para");
    expect(pressing("1. d\n2. ‸\n\n   para", "Enter")).toBe("1. d\n2. ‸\n\n   para");
  });
});

describe("Delete that joins a quoted item onto the text above it", () => {
  // The join takes the quote too: the list after the quote reads as more
  // of the joined text unless it starts at 1.
  it("restores the list after the quote", () => {
    expect(pressing("p‸\n> 2. r\n2. m\n3. n", "Delete")).toBe("p‸r\n1. m\n2. n");
  });
});

describe("A key that reaches a list only by walking past it", () => {
  // An item whose item above is the one it had, numbered as it was, keeps
  // its number: the key did not reach that list.
  it("leaves its numbers", () => {
    expect(pressing("1. ‸a\n\n- x\n\n1. y\n7. z", "Backspace")).toBe("‸a\n\n- x\n\n1. y\n7. z");
    expect(pressing("1. ‸a\n\n1) y\n7) z", "Backspace")).toBe("‸a\n\n1) y\n7) z");
    expect(pressing("    code\n1.‸\n- x\n1.\n10. t", "Enter")).toBe("    code\n\n‸\n- x\n1.\n10. t");
  });
});
