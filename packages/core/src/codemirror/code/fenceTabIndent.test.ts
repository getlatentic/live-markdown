// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { pressing } from "../lineKeys/drive";

const SHIFT_TAB = { key: "Tab", shift: true } as const;

describe("Shift-Tab in a fence's code", () => {
  it("takes the indent past the fence's own column", () => {
    expect(pressing("```\n   ‸x\n```", SHIFT_TAB)).toBe("```\n ‸x\n```");
    expect(pressing("- a\n  ```\n    ‸x\n  ```", SHIFT_TAB)).toBe("- a\n  ```\n  ‸x\n  ```");
  });

  it("stops at the fence's column, which keeps the code in its item", () => {
    const doc = "- a\n  ```\n  - ‸w10\n  ```";
    expect(pressing(doc, SHIFT_TAB)).toBe(doc);
    const plain = "- a\n  ```\n  ‸w10\n  ```";
    expect(pressing(plain, SHIFT_TAB)).toBe(plain);
  });
});
