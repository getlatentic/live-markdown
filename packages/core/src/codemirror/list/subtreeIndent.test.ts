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
