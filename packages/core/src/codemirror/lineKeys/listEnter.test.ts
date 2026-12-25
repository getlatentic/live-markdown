// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { marked, mount, press, pressing, unmount } from "./drive";

import { destroyEditors, makeEditor, text } from "../core/editorTestHarness";
import { lineStructure } from "../core/lineStructure";
import { lineKey } from "./lineKey";
import { kindOfLine } from "./lineKind";

describe("listContinuation — Enter continues a tight list", () => {
  afterEach(destroyEditors);

  it("drops a new bullet tight under a non-empty bullet item", () => {
    const view = makeEditor("- first", 7); // caret at end of the item
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- first\n- ");
    expect(view.state.selection.main.head).toBe("- first\n- ".length);
  });

  it("increments the number for an ordered item", () => {
    const view = makeEditor("1. first", 8);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("1. first\n2. ");
  });

  it("preserves indentation for a nested bullet", () => {
    const view = makeEditor("  - deep", 8);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("  - deep\n  - ");
  });

  // Fall-through cases: the command declines (returns false) so the stock
  // markdown / default Enter handlers take over — no insertion of its own.
  it("leaves the list on an empty item, with an empty line between it and the text above", () => {
    // Directly under an item, what is typed next would be a further line of
    // that item, not a paragraph.
    for (const [above, left] of [
      ["", ""],
      ["- one\n", "- one\n\n"],
      ["- zero\n- one\n", "- zero\n- one\n\n"],
      ["- one\n\n", "- one\n\n"],
    ]) {
      const view = makeEditor(`${above}- `, above.length + 2);
      expect(lineKey(view, "Enter")).toBe(true);
      expect(text(view)).toBe(left);
      expect(view.state.selection.main.head).toBe(left.length);
    }
  });

  it("makes what is typed after leaving a list a paragraph, not a line of the last item", () => {
    const view = makeEditor("- one\n- ", 8);
    expect(lineKey(view, "Enter")).toBe(true);
    view.dispatch({ changes: { from: view.state.selection.main.head, insert: "after" } });
    expect(text(view)).toBe("- one\n\nafter");
    expect(kindOfLine(view.state, 3)).toBe("paragraph");
  });

  it("moves an empty nested item out one level", () => {
    const doc = "- one\n  - ";
    const view = makeEditor(doc, doc.length);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- one\n- ");
  });

  it("moves an empty nested item after a sibling out one level", () => {
    const doc = "- one\n  - two\n  - ";
    const view = makeEditor(doc, doc.length);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- one\n  - two\n- ");
  });

  it("keeps a quote's marker when an empty item in it leaves the list", () => {
    const doc = "> - one\n> - ";
    const view = makeEditor(doc, doc.length);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("> - one\n>\n> ");
  });

  it("adds no line above the first item of a quote's list", () => {
    const doc = "- one\n> - ";
    const view = makeEditor(doc, doc.length);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- one\n> ");
  });

  it("continues a task item with an unchecked box", () => {
    const view = makeEditor("- [x] task", 10);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- [x] task\n- [ ] ");
  });

  it("splits an item in two at a caret inside its text", () => {
    const view = makeEditor("- first", 3); // caret inside "first"
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- f\n- irst");
  });

  it("opens a plain new line below a line outside any list", () => {
    const view = makeEditor("plain text", 10);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("plain text\n");
  });
});

describe("tightListContinuation — task split at content start (#95)", () => {
  afterEach(destroyEditors);

  it("keeps an empty parseable checkbox above and moves the text down", () => {
    const doc = "- [ ] File & Folder";
    const view = makeEditor(doc, doc.indexOf("File"));
    expect(lineKey(view, "Enter")).toBe(true);
    // The remaining item keeps its trailing space — `- [ ]` without it parses
    // as a bullet with literal `[ ]` text and the checkbox markdown shows raw.
    expect(text(view)).toBe("- [ ] \n- [ ] File & Folder");
    expect(view.state.selection.main.head).toBe(text(view).indexOf("File"));
    const s = view.state;
    expect(lineStructure(s, s.doc.line(1)).list?.task).toBe(true);
    expect(lineStructure(s, s.doc.line(2)).list?.task).toBe(true);
  });

  it("a checked item keeps its state on the moved line; the empty box is unchecked", () => {
    const doc = "- [x] Done thing";
    const view = makeEditor(doc, doc.indexOf("Done"));
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- [ ] \n- [x] Done thing");
  });

  it("preserves nesting indentation", () => {
    const doc = "- a\n  - [ ] sub";
    const view = makeEditor(doc, doc.indexOf("sub"));
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- a\n  - [ ] \n  - [ ] sub");
  });

  it("declines inside a code fence", () => {
    const doc = "```\n- [ ] x\n```";
    const view = makeEditor(doc, doc.indexOf("x"));
    expect(lineKey(view, "Enter")).toBe(false);
    expect(text(view)).toBe(doc);
  });

  it("leaves the list on an empty task item", () => {
    const view = makeEditor("- [ ] one\n- [ ] ", 16);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- [ ] one\n\n");
  });

  it("splits a task in two at a caret inside its text", () => {
    const doc = "- [ ] File";
    const view = makeEditor(doc, doc.indexOf("ile"));
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("- [ ] F\n- [ ] ile");
  });
});

describe("Enter in an ordered list moves the numbers below up", () => {
  afterEach(destroyEditors);

  it("in a quoted list", () => {
    const view = makeEditor("> 1. a\n> 2. b", "> 1. a".length);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe("> 1. a\n> 2. \n> 3. b");
  });

  it("where items are written further in than their list", () => {
    const view = makeEditor(" 1. a\n 2. b", " 1. a".length);
    expect(lineKey(view, "Enter")).toBe(true);
    expect(text(view)).toBe(" 1. a\n 2. \n 3. b");
  });
});

function entered(doc: string): string {
  const view = mount(doc);
  try {
    press(view, "Enter");
    return marked(view);
  } finally {
    unmount(view);
  }
}

describe("Enter over a selection across ordered items", () => {
  it("numbers the items after the selection from the new item", () => {
    expect(entered("1. a«b\n2. c»d\n3. e")).toBe("1. a\n2. ‸d\n3. e");
    expect(entered("> 1. a«b\n> 2. c»d\n> 3. e")).toBe("> 1. a\n> 2. ‸d\n> 3. e");
    expect(entered(" 1. a«b\n 2. c»d\n 3. e")).toBe(" 1. a\n 2. ‸d\n 3. e");
    expect(entered("1. a«b\n2. c\n3. d»e\n4. f")).toBe("1. a\n2. ‸e\n3. f");
  });
});

describe("Enter over a selection whose deletion changes the lines after it", () => {
  it("does nothing where one fence of a code block would stay and make code of what follows", () => {
    expect(entered("- a«b\n\n```\nx»y\n```\npara")).toBe("- a«b\n\n```\nx»y\n```\npara");
  });

  // Deleting a heading's mark lets the line after it continue the text. The
  // split keeps the lines as the deletion leaves them.
  it("splits the item", () => {
    expect(entered(">\t1. - «#» h\n\t-a")).toBe(">\t1. - \n>      - ‸h\n\t-a");
  });
});

describe("Enter at the end of an item whose further lines start after an empty line", () => {
  // An empty item ends at an empty line: the lines past it would leave the
  // list. They stay in the item, and the new one goes after them.
  it("puts the new item after them", () => {
    expect(entered("- a‸\n\n  para")).toBe("- a\n\n  para\n- ‸");
    expect(entered("1. a‸\n\n   para\n2. b")).toBe("1. a\n\n   para\n2. ‸\n3. b");
    expect(entered("- a‸\n\n  para\n\n- b")).toBe("- a\n\n  para\n- ‸\n\n- b");
  });

  it("moves lines that follow without one to the new item", () => {
    expect(entered("- a‸\n  more\n\n  para")).toBe("- a\n- ‸\n  more\n\n  para");
  });
});

describe("Enter over a selection that ends in the next line's prefix", () => {
  // What follows the selection goes to the new item as written, its quote
  // mark too.
  it("carries the prefix past the selection's end", () => {
    expect(entered("- a«b\n»> r")).toBe("- a\n- ‸> r");
    expect(entered("- a«b\n> »r")).toBe("- a\n- ‸r");
  });
});

describe("Enter over a selection that joins a list to one that repeats its number", () => {
  // The new item and the joining items repeat the number as the list
  // does, all of them.
  it("numbers the items past the selection", () => {
    expect(entered("2. a\n2. b«\n1) »c\n3. x\n3. y\n4. z")).toBe("2. a\n2. b\n2. ‸c\n2. x\n2. y\n2. z");
  });
});

describe("Enter on an item numbered 999999999", () => {
  // Ten digits are no marker: the new item repeats the number.
  it("repeats the number", () => {
    expect(entered("999999999. a‸")).toBe("999999999. a\n999999999. ‸");
  });
});

describe("Enter in a list numbered with leading zeros", () => {
  // The numbers keep their width, as the list writes them.
  it("keeps the zeros", () => {
    expect(entered("007. a‸\n008. b\n009. c")).toBe("007. a\n008. ‸\n009. b\n010. c");
    expect(entered("09. a‸\n10. b")).toBe("09. a\n10. ‸\n11. b");
  });

  // An item whose number grows a digit and whose spaces after the marker
  // cannot shrink moves its text, further lines with it.
  it("moves an item's further lines with a wider number", () => {
    expect(entered("8. a‸\n9. b\n   more\n10. c")).toBe("8. a\n9. ‸\n10. b\n    more\n11. c");
    expect(entered("> q\n8. ‸a\n9. b\n   more\n10. c")).toBe("> q\n8. \n9. ‸a\n10. b\n    more\n11. c");
  });

  // The list's width holds where a number shrinks back into it.
  it("pads a number that loses a digit to the list's width", () => {
    expect(pressing("08. a\n‸09. b\n10. c", "Backspace")).toBe("08. a\n    ‸b\n09. c");
  });

  it("keeps them on Enter at an item's start under text", () => {
    expect(entered("> q\n01. ‸a\n02. b\n03. c")).toBe("> q\n01. \n02. ‸a\n03. b\n04. c");
    expect(entered("> q\n009. ‸a\n010. b")).toBe("> q\n009. \n010. ‸a\n011. b");
  });
});

describe("Enter in an item written with tabs or a bare quote mark", () => {
  it("keeps how the line it splits writes them", () => {
    expect(entered(">\t- a‸b")).toBe(">\t- a\n>   - ‸b");
    expect(entered(">- a‸b\n>- c")).toBe(">- a\n> - ‸b\n>- c");
  });
});

describe("Enter in a bullet item inside an ordered item", () => {
  it("leaves the ordered list's numbers alone", () => {
    expect(entered("1. a\n   - b‸\n2. c")).toBe("1. a\n   - b\n   - ‸\n2. c");
  });
});

describe("Enter over a selection that ends at or in the next item's marker", () => {
  it("keeps one marker", () => {
    expect(entered("1. a«b\n»2. c\n3. d")).toBe("1. a\n2. ‸c\n3. d");
    expect(entered("- a«b\n»- c\n- d")).toBe("- a\n- ‸c\n- d");
    expect(entered("1. a«b\n2». c\n3. d")).toBe("1. a\n2. ‸c\n3. d");
  });
});

describe("Enter numbers the items below where a wider number moves their lines", () => {
  it("moves the further lines of an item whose number grows a digit", () => {
    expect(entered("8. a‸\n9. b\n\n   more\n10. c")).toBe("8. a\n9. ‸\n10. b\n\n    more\n11. c");
  });
});

describe("Enter over a selection that removes items of other lists", () => {
  it("numbers each list's items after the deletion on from the item before them", () => {
    expect(entered("1. a\n   1. x«y\n2. c»d\n3. e")).toBe("1. a\n   1. x\n   2. ‸d\n2. e");
    expect(entered("1. a\n   - b«x\n2. c»d\n3. e")).toBe("1. a\n   - b\n   - ‸d\n2. e");
    expect(entered("1. a«b\n2. c\n\nPara\n\n3. x»y\n4. z")).toBe("1. a\n2. ‸y\n3. z");
  });
});

describe("Enter over a selection that takes the first items of a nested list", () => {
  // The rest start the list under the new item, so they number from its
  // start: a list past 1 under text is text on GitHub.
  it("numbers the rest from the list's start", () => {
    expect(entered("x\n\n1. a«a\n   1. b»b\n   2. c\n2. d")).toBe("x\n\n1. a\n2. ‸b\n   1. c\n3. d");
    expect(entered("1. a«a\n   1. b»b\n   2. c\n2. d")).toBe("1. a\n2. ‸b\n   1. c\n3. d");
    expect(entered("1. a\n   1. x«x\n      1». p\n      2. q\n   2. y\n2. b")).toBe("1. a\n   1. x\n   2. ‸p\n      1. q\n   3. y\n2. b");
  });
});

describe("Enter over a selection that carries an item with a sub-list", () => {
  // The rest of the list it came from now stands beside that sub-list.
  it("counts the rest on from the sub-list", () => {
    expect(entered("1. a«a\n   1. b»b\n      1. x\n   2. c\n2. d")).toBe("1. a\n2. ‸b\n      1. x\n   2. c\n3. d");
    expect(entered("- a«a\n  1. b»b\n     1. x\n  2. c")).toBe("- a\n- ‸b\n     1. x\n  2. c");
    expect(entered("1. a«a\n   1. b»b\n      - x\n   2. c\n2. d")).toBe("1. a\n2. ‸b\n      - x\n   1. c\n3. d");
  });
});

describe("Enter over a selection whose new item stands right of the rest", () => {
  // The rest stand left of the new item's text, so they are its siblings.
  it("counts the rest on from the new item", () => {
    expect(entered("1. a\n   1. b«b\n2. c\n   1. d»e\n   2. f\n3. h")).toBe("1. a\n   1. b\n   2. ‸e\n   3. f\n2. h");
    expect(entered("1. a«b\n- c\n  1. d»e\n  2. f")).toBe("1. a\n2. ‸e\n  3. f");
    expect(entered("10. a«a\n   1. b»b\n   2. c")).toBe("10. a\n11. ‸b\n   12. c");
  });
});

describe("Enter over a selection that renumbers the sub-list the rest join", () => {
  it("counts the rest on from the sub-list's new numbers", () => {
    expect(entered("1. a«a\n2. b\n   1. x\n      1. p»q\n      2. r\n   2. y\n3. c")).toBe("1. a\n2. ‸q\n      1. r\n   2. y\n3. c");
    expect(entered("- a«a\n- b\n  1. x\n     1. p»q\n     2. r\n  2. y")).toBe("- a\n- ‸q\n     1. r\n  2. y");
  });
});

describe("Enter over a selection that takes the first item of a sub-list", () => {
  it("keeps the rest of the sub-list in the new item, numbered from its start", () => {
    expect(entered("9. a«a\n   1. b»b\n   2. c\n10. d")).toBe("9. a\n10. ‸b\n    1. c\n11. d");
  });
});

describe("Enter over a selection that deletes the end of the sub-list the rest would join", () => {
  // The rest then start a list of their own in the new item, from the start
  // of the one they were in: a list starting above 1 there is text.
  it("numbers the rest from the start of their list", () => {
    expect(entered("1. a«a\n   1. b\n      1. x»y\n   2. c\n2. d")).toBe("1. a\n2. ‸y\n   1. c\n3. d");
    expect(entered("1. a«a\n   1. b\n      1. p\n      2. x»y\n   2. c\n   3. e\n2. d")).toBe("1. a\n2. ‸y\n   1. c\n   2. e\n3. d");
    expect(entered("- a«a\n  1. b\n     1. x»y\n  2. c")).toBe("- a\n- ‸y\n  1. c");
  });
});

describe("Enter over a selection whose end item's sub-list joins the split list", () => {
  it("counts that sub-list on from the new item", () => {
    expect(entered("1. x\n   1. a«\n2. b»\n   1. y\n   2. w\n3. c")).toBe("1. x\n   1. a\n   2. ‸\n   3. y\n   4. w\n2. c");
    expect(entered("- x\n  1. a«\n- b»\n  1. y\n- c")).toBe("- x\n  1. a\n  2. ‸\n  3. y\n- c");
  });
});

describe("Enter over a selection whose end item's sub-list stands after other blocks", () => {
  // The sub-list follows a paragraph, a quote or code, not the new item, so
  // it is a list of its own and keeps its numbers.
  it("leaves its numbers", () => {
    expect(entered("1. x\n   1. a«\n2. b»\n   text\n   1. y\n3. c")).toBe("1. x\n   1. a\n   2. ‸\n   text\n   1. y\n2. c");
    expect(entered("1. x\n   1. a«\n2. b»b\n\n   para\n\n   1. y\n3. c")).toBe("1. x\n   1. a\n   2. ‸b\n\n   para\n\n   1. y\n2. c");
    expect(entered("1. x\n   1. a«\n2. b»b\n   > q\n   1. y\n3. c")).toBe("1. x\n   1. a\n   2. ‸b\n   > q\n   1. y\n2. c");
    expect(entered("- x\n  1. a«\n- b»\n  text\n  1. y\n- c")).toBe("- x\n  1. a\n  2. ‸\n  text\n  1. y\n- c");
  });

  it("counts on across empty lines alone", () => {
    expect(entered("1. x\n   1. a«\n2. b»\n\n   1. y\n3. c")).toBe("1. x\n   1. a\n   2. ‸\n\n   3. y\n2. c");
  });
});

describe("Enter over a selection from a list item's quoted list", () => {
  // The quoted item is the line's innermost: it is the one split.
  it("splits the quoted item", () => {
    expect(entered("1. > 1. a«a\n   > 2. b»b\n   > 3. c\n2. d")).toBe("1. > 1. a\n   > 2. ‸b\n   > 3. c\n2. d");
  });
});

describe("Enter over a selection whose rest stands left of the split item's marker", () => {
  // Left of the split item's marker, the items join the list of the outer
  // item they stand beside, and count on from it.
  it("counts on from that outer item", () => {
    expect(entered("1. a\n   1. b\n      1. c«d\n2. e»f\n   1. g\n   2. h")).toBe("1. a\n   1. b\n      1. c\n      2. ‸f\n   2. g\n   3. h");
    expect(entered("1. a\n   1. b\n      - c«d\n2. e\n   1. f\n      1. g»h\n   2. i\n3. j")).toBe("1. a\n   1. b\n      - c\n      - ‸h\n   2. i\n2. j");
    expect(entered("- a\n  1. b\n     1. c«d\n- e\n  1. f\n  2. g»h\n  3. i")).toBe("- a\n  1. b\n     1. c\n     2. ‸h\n  2. i");
  });
});

describe("Enter over a selection in a quote whose end item's sub-list joins the split list", () => {
  it("counts on from the new item", () => {
    expect(entered("> 1. a\n>    1. b\n>       1. c«d\n>       2. d\n>    2. e»f\n>       1. g\n>       2. h")).toBe("> 1. a\n>    1. b\n>       1. c\n>       2. ‸f\n>       3. g\n>       4. h");
  });
});

describe("Enter at the start of a nested ordered item after a sibling", () => {
  // Under a sibling the new item needs no empty line; the item moves down
  // and counts on.
  it("opens an item above it and numbers on", () => {
    expect(entered("1. a\n   1. b\n   2. ‸c")).toBe("1. a\n   1. b\n   2. \n   3. ‸c");
    expect(entered("> 1. a\n>    1. b\n>    2. ‸c")).toBe("> 1. a\n>    1. b\n>    2. \n>    3. ‸c");
    expect(entered("> - a\n>    1. ‸c")).toBe("> - a\n>\n>    1. \n>    2. ‸c");
  });
});

describe("Enter at the start of a list's first item with no text above", () => {
  // An empty item needs an empty line above it only under text.
  it("opens the item directly above", () => {
    expect(entered("  2. ‸b")).toBe("  2. \n  3. ‸b");
    expect(entered("- a\n\n   1. ‸b")).toBe("- a\n\n   1. \n   2. ‸b");
    expect(entered("> 1. a\n>\n>    1. ‸b")).toBe("> 1. a\n>\n>    1. \n>    2. ‸b");
  });
});

describe("Enter over a selection that joins a list written with one number", () => {
  // The new item stands between items of two lists: the one before it
  // and the item before that say how its list numbers.
  it("repeats the number", () => {
    expect(entered("1. a\n1. b«\n\npara\n\n»1. c\n2. d")).toBe("1. a\n1. b\n1. ‸c\n1. d");
  });
});

describe("Enter in a list whose first items share a number", () => {
  // The first two items say how a list numbers, wherever its items stand.
  it("repeats the number before the new item", () => {
    expect(entered("1. a\n1. b\n2. c\n2. d‸")).toBe("1. a\n1. b\n2. c\n2. d\n2. ‸");
  });
});

describe("Enter on an empty item leaving a list whose items repeat", () => {
  // The items after it keep how they stood: `c` repeated the item that
  // goes, and `d` repeated `c`.
  it("leaves their numbers", () => {
    expect(entered("1. a\n2. b\n2. ‸\n2. c\n2. d")).toBe("1. a\n2. b\n\n‸\n2. c\n2. d");
  });
});

describe("Enter in a counting list with a number written twice", () => {
  it("counts on, and the items that repeated the one before repeat the new one", () => {
    expect(entered("1. top\n   1. a\n   2. b\n   2. ‸c\n   2. d")).toBe("1. top\n   1. a\n   2. b\n   3. \n   3. ‸c\n   3. d");
    expect(entered("1. a\n2. b\n2. c‸")).toBe("1. a\n2. b\n2. c\n3. ‸");
    expect(entered("1. a\n2. b‸\n2. c")).toBe("1. a\n2. b\n3. ‸\n3. c");
    expect(entered("1. a\n‸2. b\n2. c\n3. d")).toBe("1. a\n2. \n3. ‸b\n3. c\n4. d");
  });
});

describe("Enter at the start of an item in a list that repeats one number", () => {
  it("keeps the number", () => {
    expect(entered("text\n1. ‸a\n1. b")).toBe("text\n\n1. \n1. ‸a\n1. b");
    expect(entered("1. a\n   1. b\n   1. ‸c\n   1. d")).toBe("1. a\n   1. b\n   1. \n   1. ‸c\n   1. d");
  });
});

describe("Enter in an item whose number widens, with a sub-list", () => {
  it("moves the sub-list with the item's text", () => {
    expect(pressing("99. ‸h\n    1. g\n    2. f\n100. i", "Enter")).toBe("99. \n100. ‸h\n     1. g\n     2. f\n101. i");
    expect(pressing("99. h‸\n    1. g\n    2. f\n100. i", "Enter")).toBe("99. h\n100. ‸\n     1. g\n     2. f\n101. i");
  });
});

describe("Enter on an empty ordered item after another", () => {
  // The line empties; the items after it stay in the list and count on.
  it("counts the items after it on", () => {
    expect(pressing("1) a\n2) \n3) ‸\n4) f", "Enter")).toBe("1) a\n2) \n\n‸\n3) f");
  });
});

describe("Enter on an empty item whose sub-list joins the sub-list above", () => {
  it("counts the joined sub-list on", () => {
    expect(pressing("1. a\n   1. p\n2. ‸\n   1. x\n3. c", "Enter")).toBe("1. a\n   1. p\n\n‸\n   2. x\n2. c");
  });
});

describe("Enter in a quoted item whose number widens", () => {
  // In a quote, as outside one, the next line's text column is read past
  // the quote marks.
  it("numbers the new item as outside a quote", () => {
    expect(pressing("> 1. b\n>    9) ‸x\n>\n> 2. d", "Enter")).toBe("> 1. b\n>\n>    9) \n>    10) ‸x\n>\n> 2. d");
  });
});

describe("Enter in an item whose prefix has a tab", () => {
  // A tab stands for the columns up to the next stop of four; a line the
  // key writes again spells them as spaces.
  it("gives the new item the columns the tab stood for", () => {
    expect(pressing("-\ta‸\n-\tb", "Enter")).toBe("-\ta\n-   ‸\n-\tb");
    expect(pressing(">\t- a‸\n>\t- b", "Enter")).toBe(">\t- a\n>   - ‸\n>\t- b");
    expect(pressing("- a\n\t- b‸\n\t- c", "Enter")).toBe("- a\n\t- b\n    - ‸\n\t- c");
    expect(pressing("> - a\n>\t- b‸", "Enter")).toBe("> - a\n>\t- b\n>   - ‸");
  });

  it("renumbers an item after it in spaces", () => {
    expect(pressing("1.\ta‸\n2.\tb", "Enter")).toBe("1.\ta\n2.  ‸\n3.  b");
  });
});
