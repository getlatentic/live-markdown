// @vitest-environment jsdom
/** Backspace joining lines of indented code in items and quotes whose markers
 *  share a line takes the container's indent and marks, and none of the code. */
import { Parser } from "commonmark";
import { describe, expect, it } from "vitest";

import { pressing } from "../lineKeys/drive";

it.each([
  ["- >   - p\n  >\n  >           a\n‸  >           b", "- >   - p\n  >\n  >           a‸      b"],
  ["- -\tp\n\n        a\n‸        b", "- -\tp\n\n        a‸    b"],
])("%j gives %j", (before, joined) => {
  expect(pressing(before, "Backspace")).toBe(joined);
});

describe("the blank line in a block of code in a container", () => {
  it.each([
    ["Delete", "- a\n\n      x\n‸\n      y", "- a\n\n      x\n  ‸    y"],
    ["Backspace", "- a\n\n      x\n\n‸      y", "- a\n\n      x\n‸      y"],
    ["Delete", "> - a\n>\n>       x\n>‸\n>       y", "> - a\n>\n>       x\n>   ‸    y"],
    ["Delete", "- ```\n  x\n‸\n  y\n  ```", "- ```\n  x\n  ‸y\n  ```"],
    ["Backspace", "- ```\n  x\n\n  ‸y\n  ```", "- ```\n  x\n  ‸y\n  ```"],
    ["Delete", "1. >\t- a\n   >\n   >\t    \ty z\n   >‸\n   >\t        y z", "1. >\t- a\n   >\n   >\t    \ty z\n   >\t  ‸      y z"],
  ])("goes whole with %s: %j gives %j", (key, before, after) => {
    expect(pressing(before, key)).toBe(after);
  });
});

/** The text of the code blocks of `doc`, read by a parser the editor does not use. */
function codeIn(doc: string): string[] {
  const found: string[] = [];
  const walker = new Parser().parse(doc).walker();
  for (let event = walker.next(); event; event = walker.next()) {
    if (event.entering && event.node.type === "code_block") found.push(event.node.literal ?? "");
  }
  return found;
}

describe("taking a blank line out of code leaves the rest of the code as it was", () => {
  // The container's first line, and what its later lines start with.
  const containers = [["- p", "  "], ["12. p", "    "], ["> p", "> "], ["> p", ">"], ["> - p", ">   "], ["- > p", "  > "], ["- - p", "    "], ["- p\n  1. q", "     "], ["> > p", "> > "], ["-\tp", "\t"]];
  const styles = [{ open: "", indent: "     " }, { open: "", indent: "\t\t" }, { open: "```", indent: "" }, { open: "~~~", indent: "  " }];
  const cases = containers.flatMap(([head, prefix]) => styles.flatMap(({ open, indent }) => ["", "blank as wide as the prefix"].map((blank) => ({ head, prefix, open, indent, blank: blank && prefix }))));

  it.each(cases)("%j", ({ head, prefix, open, indent, blank }) => {
    const bare = prefix.trimEnd();
    const lines = [head, bare, ...(open ? [prefix + open] : []), `${prefix}${indent}one`, blank || bare, `${prefix}${indent}  two`, ...(open ? [prefix + open] : [])];
    const at = lines.indexOf(`${prefix}${indent}one`) + 1;
    const [code] = codeIn(lines.join("\n"));
    expect(code).toMatch(/one\n *\n[ \t]*two\n$/);
    const wanted = [code.replace(/\n *\n/, "\n")];

    const marked = (row: number, edge: "start" | "end") => lines.map((line, i) => (i !== row ? line : edge === "start" ? `‸${line}` : `${line}‸`)).join("\n");
    expect(codeIn(pressing(marked(at, "end"), "Delete").replace("‸", ""))).toEqual(wanted);
    expect(codeIn(pressing(marked(at + 1, "start"), "Backspace").replace("‸", ""))).toEqual(wanted);
  });
});

it.each([
  ["Delete", "-‸\n      code"],
  ["Backspace", "-\n‸      code"],
  ["Delete", "> -‸\n>       code"],
  ["Delete", "- a\n-‸\n      code\n- b"],
])("%s between an empty item's marker and its code keeps the marker: %j", (key, before) => {
  const markers = (doc: string) => doc.match(/-/g)?.length;
  expect(markers(pressing(before, key))).toBe(markers(before));
});
