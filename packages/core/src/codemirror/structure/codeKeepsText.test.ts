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
