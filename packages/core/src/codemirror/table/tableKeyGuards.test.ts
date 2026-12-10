// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { pressing } from "../lineKeys/drive";

const QUOTED = "> | a | b |\n> |---|---|\n> | 1 | 2 |";
const IN_ITEM = "- | a | b |\n  |---|---|\n  | 1 | 2 |";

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
