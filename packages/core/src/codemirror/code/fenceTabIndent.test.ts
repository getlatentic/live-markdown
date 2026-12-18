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

  it("keeps code in an item or quote whose mark opens the fence's line", () => {
    for (const doc of ["- ```\n  ‸w1\n  ```", "1. ```\n   ‸w1\n   ```", "- > ```\n  > ‸w1\n  > ```"]) expect(pressing(doc, SHIFT_TAB), doc).toBe(doc);
  });
});

describe("Shift-Tab in a fence opened past a tab", () => {
  it("counts the tab as the column it reaches", () => {
    for (const doc of ["1.\t```\n    ‸x\n    ```", "-\t```\n    ‸x\n    ```"]) expect(pressing(doc, SHIFT_TAB), doc).toBe(doc);
  });
});

