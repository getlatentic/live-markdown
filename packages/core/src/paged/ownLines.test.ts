import { expect, it } from "vitest";

import { ownLines } from "./ownLines";

it("is the same text, whatever is in it", () => {
  for (const text of ["", "\n", "one\ntwo\n\n", 'a "quote" \\ and\ttab\r\nnext', "é 😀 \u2028 \u0000 \ud800 end"]) expect(ownLines(text).toString()).toBe(text);
});
