// @vitest-environment jsdom
// Rules decided against what other editors do, each run through the editor's
// own bindings. The full table is in model/line-keys.tsv.
import { describe, expect, it } from "vitest";

import { marked, mount, press, pressing, type, unmount } from "./drive";

function after(doc: string, act: (view: ReturnType<typeof mount>) => void): string {
  const view = mount(doc);
  try {
    act(view);
    return marked(view);
  } finally {
    unmount(view);
  }
}

const enter = (doc: string): string => after(doc, (view) => press(view, "Enter"));
const typed = (doc: string, text: string): string => after(doc, (view) => type(view, text));

describe("Enter in front of a space starts the new line without it", () => {
  it.each([
    ["a paragraph", "word‸ text", "word\n‸text"],
    ["a quote", "> word‸ text", "> word\n> ‸text"],
    ["a bullet", "- word‸ text", "- word\n- ‸text"],
    ["an item's second line", "- one\n  word‸ text", "- one\n  word\n  ‸text"],
  ])("in %s", (_name, doc, split) => {
    expect(enter(doc)).toBe(split);
  });

});

describe("Enter at the end of a heading in a quote", () => {
  it("carries the quote on to the new line", () => {
    expect(enter("> ## word‸")).toBe("> ## word\n> ‸");
  });
});

describe("Enter at the start of an item's second line", () => {
  it.each([
    ["a bullet", "- one\n  ‸more", "- one\n\n  ‸more"],
    ["a number", "1. one\n   ‸more", "1. one\n\n   ‸more"],
    ["a task", "- [ ] one\n  ‸more", "- [ ] one\n\n  ‸more"],
  ])("opens an empty line above it in %s", (_name, doc, opened) => {
    expect(enter(doc)).toBe(opened);
  });
});

describe("Enter at the start of an item directly under a paragraph", () => {
  it.each([
    ["a number", "text\n1. ‸one", "text\n\n1. \n2. ‸one"],
    ["a bullet", "text\n- ‸one", "text\n\n- \n- ‸one"],
  ])("keeps %s a list item", (_name, doc, opened) => {
    expect(enter(doc)).toBe(opened);
  });
});

describe("Tab outside a list", () => {
  it.each(["‸word", "## ‸word", "> ‸word", "- one\n  ‸more"])("is taken and changes nothing in %j", (doc) => {
    const view = mount(doc);
    expect(press(view, "Tab")).toBe(true);
    expect(press(view, { key: "Tab", shift: true })).toBe(true);
    expect(marked(view)).toBe(doc);
    unmount(view);
  });
});

describe("a code fence typed in front of text", () => {
  it("wraps that line, and leaves the lines below as they were", () => {
    expect(typed("‸word text\nbelow", "```")).toBe("```‸\nword text\n```\nbelow");
  });

  it("takes one word as the language being named", () => {
    expect(typed("``‸js", "`")).toBe("```‸js");
  });
});

describe("a marker typed in front of a line's own marker", () => {
  it.each([
    ["a heading for a bullet", "- ‸word", "# ", "# ‸word"],
    ["a heading for a task", "- [ ] ‸word", "## ", "## ‸word"],
    ["a bullet for a heading", "## ‸word", "- ", "- ‸word"],
    ["a number for a bullet", "- ‸word", "1. ", "1. ‸word"],
    ["a bullet for a number", "1. ‸word", "- ", "- ‸word"],
    ["a quote for a heading", "## ‸word", "> ", "> ‸word"],
    ["another level for a heading", "## ‸word", "# ", "# ‸word"],
    ["a nested bullet's heading", "- one\n  - ‸word", "# ", "- one\n  # ‸word"],
  ])("replaces it: %s", (_name, doc, text, replaced) => {
    expect(typed(doc, text)).toBe(replaced);
  });

  it.each([
    ["a bullet in a bullet", "- ‸word", "- ", "- - ‸word"],
    ["a number in a number", "1. ‸word", "1. ", "1. 1. ‸word"],
    ["a marker after text", "- a‸word", "# ", "- a# ‸word"],
  ])("is left as typed: %s", (_name, doc, text, same) => {
    expect(typed(doc, text)).toBe(same);
  });
});

const backspace = (doc: string): string => after(doc, (view) => press(view, "Backspace"));
const tab = (doc: string): string => after(doc, (view) => press(view, "Tab"));

describe("a key pressed over a selection", () => {
  it.each([
    ["Enter in an item makes the rest the next item", enter, "- one «two» three", "- one\n- ‸three"],
    ["Enter over a whole item's text leaves an empty item above", enter, "- «one»", "- \n- ‸"],
    ["Enter across two items splits where the selection began", enter, "- one «two\n- three» four", "- one\n- ‸four"],
    ["Enter in a quote keeps both halves in the quote", enter, "> one «two» three", "> one\n> ‸three"],
    ["Backspace takes the selected text and nothing more", backspace, "- «word» text", "- ‸ text"],
    ["Tab nests every selected item", tab, "- one\n- «two\n- three»", "- one\n  - «two\n  - three»"],
  ])("%s", (_name, key, doc, result) => {
    expect(key(doc)).toBe(result);
  });
});

describe("Enter in a numbered list", () => {
  it("counts the items below on from the new one", () => {
    expect(enter("1. a‸b\n2. c\n3. d")).toBe("1. a\n2. ‸b\n3. c\n4. d");
  });

  it("repeats the number of a list written with one", () => {
    expect(enter("1. a‸b\n1. c")).toBe("1. a\n1. ‸b\n1. c");
  });

  it("opens an item above a nested one after an empty line, where it reads as an item", () => {
    expect(enter("- one\n   1. ‸two")).toBe("- one\n\n   1. \n   2. ‸two");
  });
});

describe("Enter in a list with gaps", () => {
  it("puts the new item directly below, as in a list without them", () => {
    expect(enter("- zero\n\n- one‸ two")).toBe("- zero\n\n- one\n- ‸two");
  });
});

describe("Enter in a line of a quote written without its mark", () => {
  it.each([
    ["at its start", "> said\n‸word text", "> said\n>\n> ‸word text"],
    ["in its text", "> said\nword‸ text", "> said\nword\n> ‸text"],
  ])("keeps both lines in the quote: %s", (_name, doc, result) => {
    expect(enter(doc)).toBe(result);
  });
});

describe("Backspace at the start of a heading under a code block", () => {
  it("leaves both whole and puts the caret beside the block", () => {
    expect(backspace("```\ncode\n```\n## ‸Title")).toBe("```\ncode‸\n```\n## Title");
  });
});

const BOLD = { key: "b", mod: true };
const pressed = (doc: string, ...keys: Parameters<typeof press>[1][]): string => after(doc, (view) => keys.forEach((key) => press(view, key)));

describe("the bold shortcut", () => {
  it.each([
    ["pressed twice with a caret leaves the text as it was", "wo‸rd", [BOLD, BOLD], "wo‸rd"],
    ["pressed twice beside italic text takes its own pair away", "‸*slanted*", [BOLD, BOLD], "‸*slanted*"],
    ["just after bold text takes that text's markers, as just inside it does", "**bold**‸ text", [BOLD], "bold‸ text"],
    ["in a code block changes nothing", "```\nco‸de\n```", [BOLD], "```\nco‸de\n```"],
    ["over several lines marks each line's text by itself", "- «one\n- two»", [BOLD], "- **«one**\n- **two»**"],
    ["over several lines, pressed again, takes every pair away", "- «one\n- two»", [BOLD, BOLD], "- «one\n- two»"],
  ])("%s", (_name, doc, keys, result) => {
    expect(pressed(doc, ...keys)).toBe(result);
  });
});

describe("an arrow key at a nested item", () => {
  it("goes from the start of its text to the end of the line above", () => {
    expect(pressed("- one\n  - ‸two", "ArrowLeft")).toBe("- one‸\n  - two");
  });

  it("comes from the end of the line above to the start of its text", () => {
    expect(pressed("- one‸\n  - two", "ArrowRight")).toBe("- one\n  - ‸two");
  });

  it("stays at the start of the first line's text", () => {
    expect(pressed("- ‸one", "ArrowLeft")).toBe("- ‸one");
  });
});

describe("Enter at the edge of styled text", () => {
  it.each([
    ["at the end of italic text", "word *slanted‸* text", "word *slanted*\n‸text"],
    ["at the start of bold text", "word **‸bold** text", "word \n‸**bold** text"],
    ["at the end of code", "word `code‸` text", "word `code`\n‸text"],
  ])("splits the line outside the markers: %s", (_name, doc, result) => {
    expect(enter(doc)).toBe(result);
  });
});

describe("Backspace at the start of a line directly under a table", () => {
  const table = "| A | B |\n| --- | --- |\n| 1 | 2 |";

  it.each([
    ["a quote", "> ‸word"],
    ["a list item", "- ‸word"],
  ])("puts the caret at the table and leaves %s whole", (_name, line) => {
    expect(backspace(`${table}\n${line}`)).toBe(`${table}‸\n${line.replace("‸", "")}`);
  });
});

describe("a marker typed in an empty item of another kind", () => {
  // Half typed, the marker reads as an empty item inside the line's own.
  it("replaces the line's marker", () => {
    expect(typed("1. ‸", "- ")).toBe("- ‸");
    expect(typed("- ‸", "1. ")).toBe("1. ‸");
    expect(typed("> - ‸", "1. ")).toBe("> 1. ‸");
    expect(typed("x\n\n1. ‸", "* ")).toBe("x\n\n* ‸");
  });
});

describe("Backspace at the text of an ordered item between two others", () => {
  // Its text joins the item above; the items below count on from that one.
  it("numbers the items below on", () => {
    expect(pressing("1. a\n2. ‸b\n3. c", "Backspace")).toBe("1. a\n   ‸b\n2. c");
    expect(pressing("- x\n  1. a\n  2. ‸b\n  3. c", "Backspace")).toBe("- x\n  1. a\n     ‸b\n  2. c");
  });
});
