// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { pressing } from "../lineKeys/drive";

const TABLE = "| a | b |\n|---|---|\n| 1 | 2 |";
const QUOTED = "> | a | b |\n> |---|---|\n> | 1 | 2 |";
const IN_ITEM = "- | a | b |\n  |---|---|\n  | 1 | 2 |";

describe("deleting a selection beside a table", () => {
  it("leaves text that would join a row or a header where it is", () => {
    for (const doc of [`${TABLE}«\n\n»x`, `${TABLE}\n«\n»x`, `x«\n\n»${TABLE}`, `${TABLE}«\n\n»---`, `${TABLE}«\nx»y`, `- y\n«\n»${TABLE}`, `- «\n»${TABLE}`, `> «\n»${QUOTED}`]) {
      expect(pressing(doc, "Backspace"), doc).toBe(doc);
      expect(pressing(doc, "Delete"), doc).toBe(doc);
    }
  });

  it("deletes it where both keep their reading", () => {
    expect(pressing(`${TABLE}\n«\n»---`, "Backspace")).toBe(`${TABLE}\n‸---`);
    expect(pressing(`${TABLE}«\n\nx»`, "Backspace")).toBe(`${TABLE}‸`);
    expect(pressing(`x«\n»\n${TABLE}`, "Delete")).toBe(`x‸\n${TABLE}`);
    expect(pressing("a«b\n\nc»d", "Backspace")).toBe("a‸d");
  });
});

describe("deleting a selection that starts or ends in a table", () => {
  it("leaves a table it would cut into", () => {
    for (const doc of [`| a | b |\n|---|---|\n| «1 | 2 |\n\nx\n»| c | d |\n|---|---|`, `x«y\n| a | b |\n|---»|---|\n| 1 | 2 |`, `x«\n${TABLE}\n| 3 »| 4 |`]) {
      expect(pressing(doc, "Backspace"), doc).toBe(doc);
    }
  });

  it("deletes whole rows from a table's end", () => {
    expect(pressing(`${TABLE}«\n| 3 | 4 |\n\nx»`, "Backspace")).toBe(`${TABLE}‸`);
    expect(pressing(`${TABLE}«\n| 3 | 4 |»\n\nx`, "Backspace")).toBe(`${TABLE}‸\n\nx`);
  });
});

describe("text brought onto the empty line under a table in a quote or list item", () => {
  // The empty line keeps its `>` or indent, so the text lands in the
  // table's container, where it reads as a row.
  it("stays off the table", () => {
    expect(pressing(`${QUOTED}\n>\n‸x`, "Backspace")).toBe(`${QUOTED}‸\n>\nx`);
    expect(pressing(`${QUOTED}\n> \n‸x`, "Backspace")).toBe(`${QUOTED}‸\n> \nx`);
    expect(pressing(`${QUOTED}\n>‸\nx`, "Delete")).toBe(`${QUOTED}\n>‸\nx`);
    expect(pressing(`${IN_ITEM}\n  ‸\nx`, "Delete")).toBe(`${IN_ITEM}\n  ‸\nx`);
    // Delete takes the next line's marker with the join.
    expect(pressing(`${QUOTED}\n>‸\n- x`, "Delete")).toBe(`${QUOTED}\n>‸\n- x`);
    expect(pressing(`${QUOTED}\n>«\n»x`, "Backspace")).toBe(`${QUOTED}\n>«\n»x`);
    expect(pressing(`${IN_ITEM}\n  «\n»x`, "Backspace")).toBe(`${IN_ITEM}\n  «\n»x`);
  });

  it("joins a block of its own", () => {
    expect(pressing(`${QUOTED}\n>‸\n---`, "Delete")).toBe(`${QUOTED}\n>‸---`);
  });
});

describe("any deletion that would change a table's extent", () => {
  // Whatever the key, a deletion that leaves a table with other rows, or
  // none, does nothing.
  it("does nothing: a selection closing the gap under a table", () => {
    for (const doc of [`${TABLE}«\n»\ny`, `${TABLE}«\n»\n[r]: /u`, `${QUOTED}«\n>»\n> y`, `${QUOTED}\n«>\n»> y`, `- x\n\n  | a | b |\n  |---|---|\n  | 1 | 2 |«\n»\n  y`, `${TABLE}«\n| 3 | 4 |\n»\npara`, `${TABLE}\n«\n\t»y`]) {
      expect(pressing(doc, "Backspace"), doc).toBe(doc);
    }
  });

  it("does nothing: a key joining across a quoted table's gap", () => {
    expect(pressing(`${QUOTED}‸\n\n> y`, "Delete")).toBe(`${QUOTED}‸\n\n> y`);
    expect(pressing(`${QUOTED}\n>‸\n> y`, "Backspace")).toBe(`${QUOTED}‸\n>\n> y`);
    expect(pressing(`${QUOTED}\n‸>\n> y`, "Backspace")).toBe(`${QUOTED}‸\n>\n> y`);
    expect(pressing(`‸${QUOTED}\n\ny`, "Delete")).toBe(`‸${QUOTED}\n\ny`);
  });

  it("does nothing: Backspace at a table written after a list marker and a quote", () => {
    const table = "- > ‸| a | b |\n  > |---|---|\n  > | 1 | 2 |";
    expect(pressing(table, "Backspace")).toBe(table);
    expect(pressing(table, { key: "Backspace", word: true })).toBe(table);
  });

  it("goes ahead where every table keeps its rows", () => {
    expect(pressing(`${TABLE}«\n| 3 | 4 |»\n\ny`, "Backspace")).toBe(`${TABLE}‸\n\ny`);
    expect(pressing(`x«\n\n${TABLE}\n»\ny`, "Backspace")).toBe("x‸\ny");
    const nested = "> > | a | b |\n> > |---|---|\n> > | 1 | 2 |";
    expect(pressing(`${nested}\n>«\n»> t`, "Backspace")).toBe(`${nested}\n‸> t`);
  });
});

describe("Backspace on an empty quote line under a table", () => {
  // As on an empty line: the caret parks at the table, whatever follows.
  it("parks at the table", () => {
    expect(pressing(`${TABLE}\n> ‸`, "Backspace")).toBe(`${TABLE}‸\n> `);
    expect(pressing(`${TABLE}\n> ‸\nafter`, "Backspace")).toBe(`${TABLE}‸\n> \nafter`);
  });
});

describe("deletions on a line under a table", () => {
  it("edit it, as typing does", () => {
    expect(pressing(`${TABLE}\n--‸-`, "Backspace")).toBe(`${TABLE}\n-‸-`);
    expect(pressing(`${TABLE}\n«word text»`, "Backspace")).toBe(`${TABLE}\n‸`);
  });

  it("empty a row of text under a table, whatever follows", () => {
    expect(pressing(`${TABLE}\nw‸\nafter`, "Backspace")).toBe(`${TABLE}\n‸\nafter`);
  });
});

describe("Backspace at a heading under a rule", () => {
  // Joined onto the dashes, the heading's text would make them text, and
  // under a table a row.
  it("takes the caret to the rule, and then the rule away", () => {
    for (const above of [`${TABLE}\n***`, `${TABLE}\n---`, "a\n\n***"]) {
      expect(pressing(`${above}\n# ‸head`, "Backspace"), above).toBe(`${above}‸\n# head`);
      expect(pressing(`${above}\n# ‸head`, "Backspace", "Backspace"), above).toBe(`${above.slice(0, -3)}‸\n# head`);
    }
    expect(pressing(`${QUOTED}\n> ***\n> # ‸head`, "Backspace")).toBe(`${QUOTED}\n> ***‸\n> # head`);
  });
});
