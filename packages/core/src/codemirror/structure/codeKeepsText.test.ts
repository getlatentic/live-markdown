// @vitest-environment jsdom
// The core prints an item's lines at its new marker's width. A code's own
// text past where the code starts must print as written, so commonmark.js
// reads the same code before and after the key.
import { HtmlRenderer, Parser } from "commonmark";
import { describe, expect, it } from "vitest";

import { pressing } from "../lineKeys/drive";

const codes = (doc: string) => [...new HtmlRenderer().render(new Parser().parse(doc.replace(/[‸«»]/g, ""))).matchAll(/<code>([\s\S]*?)<\/code>/g)].map((m) => m[1]);

describe("code past a marker's tab, as the core renumbers its item", () => {
  it("keeps its text on Enter, Delete and Backspace", () => {
    for (const [doc, key] of [
      ["10.\t‸\n7.     \tcode", "Enter"],
      ["8. a‸\n9. \n10.     \tcode", "Delete"],
      ["8. a\n9.\t‸\n10.     \tcode", "Backspace"],
    ] as const) {
      expect(codes(pressing(doc, key)), `${key} on ${JSON.stringify(doc)}`).toEqual(codes(doc));
    }
  });
});

describe("an empty item's further code, as Backspace or Enter takes the item away", () => {
  // Left where it stands, the code would read two more spaces: the key
  // does nothing.
  it("keeps its text", () => {
    for (const key of ["Backspace", "Enter"] as const) {
      for (const doc of ["- ‸\n      code", "- ‸\n  -     code"]) {
        expect(codes(pressing(doc, key)), `${key} on ${JSON.stringify(doc)}`).toEqual(codes(doc));
      }
    }
  });

  it("leaves the item", () => {
    expect(pressing("- ‸\n      code", "Backspace")).toBe("- ‸\n      code");
  });
});

describe("Delete joining an item whose fence moves with its text", () => {
  // A fence's lines lose its own indent, so the code reads the same.
  it("joins", () => {
    const doc = "- a‸\n-  b\n   ```\n   x\n   ```";
    const out = pressing(doc, "Delete");
    expect(out).toBe("- a‸ b\n   ```\n   x\n   ```");
    expect(codes(out)).toEqual(codes(doc));
  });
});

describe("Enter leaving a list under an unclosed fence's item", () => {
  // The line it leaves empty would be more of that fence's code: the key
  // does nothing.
  it("keeps the code", () => {
    const doc = "- ```\n2. ‸\n 007. c";
    expect(codes(pressing(doc, "Enter"))).toEqual(codes(doc));
    expect(pressing(doc, "Enter")).toBe(doc);
  });
});

describe("Delete taking an empty item's marker onto the line above", () => {
  // The item goes whole, its padding too: the line above keeps its text.
  it("leaves no padding behind", () => {
    const doc = "    code‸\n-     \n- b";
    expect(pressing(doc, "Delete")).toBe("    code‸\n- b");
    expect(codes(pressing(doc, "Delete"))).toEqual(codes(doc));
    expect(pressing("1. a‸\n2.     \n3. b", "Delete")).toBe("1. a‸\n2. b");
  });
});

/** What stands in the note, with the selection gone. */
const note = (doc: string): string => doc.replace(/[«»‸]/g, "");

describe("Deleting a selection that holds a fence's opener but not its closer", () => {
  it("takes the code and leaves both fences", () => {
    const doc = "- a\n  «```\n  x»\n  ```\n  - y\n\n  z";
    for (const key of ["Backspace", "Delete"]) expect(pressing(doc, key)).toBe("- a\n  ```\n  ‸\n  ```\n  - y\n\n  z");
  });
});

describe("Deleting the line break beside a fence line", () => {
  // Another line's text on a fence's line would leave the block open.
  it("leaves the note as it is", () => {
    for (const doc of ["```\nw2«\n»```\nw3", "```\nw1\n```«\n»w2\nw3", "```«\n»w1\n```\nw2"]) {
      for (const key of ["Delete", "Backspace"]) expect(note(pressing(doc, key)), doc).toBe(note(doc));
    }
  });

  it("takes only the code that goes with it", () => {
    for (const key of ["Delete", "Backspace"]) expect(pressing("````«\nw1\n»w2", key)).toBe("````\n‸w2");
  });
});

