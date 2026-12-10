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
