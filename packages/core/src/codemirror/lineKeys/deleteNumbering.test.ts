// @vitest-environment jsdom
// Delete that takes a list's first marker into the paragraph above: the
// list now starts under paragraph text, at 1, and its other items keep
// the numbers' rules (docs/structure-core.md, "Numbers").
import { describe, expect, it } from "vitest";

import { text } from "../core/editorTestHarness";
import { mount, press, pressing, unmount } from "./drive";
import { HtmlRenderer, Parser } from "commonmark";

const html = (doc: string) => new HtmlRenderer().render(new Parser().parse(doc.replace(/[‸«»]/g, "")));

describe("Delete taking the first marker of a list under paragraph text", () => {
  it("starts the list at 1 and keeps it repeating", () => {
    expect(pressing("x‸\n1. b\n1. c\n1. d", "Delete")).toBe("x‸b\n1. c\n1. d");
    expect(pressing("- a‸\n  1. b\n  1. c\n  1. d", "Delete")).toBe("- a‸b\n  1. c\n  1. d");
  });

  // A repeating list keeps its numbers past the edit, so none is written.
  it("leaves a long repeating list as it was", () => {
    const rest = Array.from({ length: 2000 }, (_, i) => `1. item ${i}`).join("\n");
    const view = mount(`x‸\n1. b\n${rest}`);
    press(view, "Delete");
    expect(text(view)).toBe(`xb\n${rest}`);
    unmount(view);
  });

  it("keeps a number that did not count on", () => {
    expect(pressing("x‸\n1. b\n1. c\n7. d", "Delete")).toBe("x‸b\n1. c\n7. d");
  });

  it("counts on an item that counted on", () => {
    expect(pressing("x‸\n1. b\n2. c\n3. d", "Delete")).toBe("x‸b\n1. c\n2. d");
  });
});

describe("Delete on an empty item written without a space after its marker", () => {
  // The next item's text joins after a space, which keeps the marker one.
  it("writes the space and numbers the rest", () => {
    expect(pressing("1. a\n2.‸\n3. w1\n4. w2\n5. w3\n", "Delete")).toBe("1. a\n2. ‸w1\n3. w2\n4. w3\n");
    expect(pressing("- a\n-‸\n- w1\n", "Delete")).toBe("- a\n- ‸w1\n");
  });
});

describe("Delete and Backspace joining text onto a bare marker line", () => {
  it("writes the space and drops the indent the joined line had", () => {
    expect(pressing("-‸\nw1\n", "Delete")).toBe("- ‸w1\n");
    expect(pressing("-\n‸w1\n", "Backspace")).toBe("- ‸w1\n");
    expect(pressing("2.‸\n  \tw1\n", "Delete")).toBe("2. ‸w1\n");
  });

  it("does nothing where a task's text would become a block", () => {
    for (const doc of ["-‸\n- [ ] > w1\n", "> -‸\n> - [ ] # h\n"]) expect(pressing(doc, "Delete"), doc).toBe(doc);
  });
});

describe("Backspace at the start of a task's text that starts a block", () => {
  it("does nothing: the text would become the block", () => {
    for (const doc of ["a\n- [ ] ‸> w1", "a\n- [ ] ‸# h"]) expect(pressing(doc, "Backspace"), doc).toBe(doc);
  });
});

describe("Joining onto a bare marker line", () => {
  it("keeps the joined line's code as code", () => {
    expect(html(pressing("- a\n-‸\n-      w1", "Delete"))).toContain("<code>");
  });

  it("writes the space when a heading joins", () => {
    expect(pressing("-\n‸# h", "Backspace")).toBe("- ‸h");
    expect(pressing("1. a\n2.\n   ‸# h\n3. c", "Backspace")).toBe("1. a\n2. ‸h\n3. c");
  });
});

describe("Backspace on text kept in an item by its indent", () => {
  it("keeps the item after it an item, numbered to start a list at 1", () => {
    expect(pressing("1. a\n2.\n‸   w\n3. c", "Backspace")).toBe("1. a\n2.\n‸w\n1. c");
  });

  it("takes the indent where every other line reads as before", () => {
    expect(pressing("- a\n-\n‸  w\n- c", "Backspace")).toBe("- a\n-\n‸w\n- c");
  });
});

describe("Backspace at the start of a task's text that is not text at a line's start", () => {
  it("keeps the box before code and a link definition", () => {
    for (const doc of ["- [ ] ‸    x", "a\n\n- [ ] ‸[x]: /u"]) expect(pressing(doc, "Backspace"), doc).toBe(doc);
  });
});

describe("Delete and Backspace that join onto a bare marker, in the cases found by review", () => {
  it("keeps the next line's code as code", () => {
    expect(html(pressing("-‸\n      code", "Delete"))).toContain("<code>");
  });

  it("does not join a fence line onto the line above it", () => {
    expect(pressing("a«\n»```\nx", "Backspace")).toBe("a‸\n```\nx");
    expect(pressing("- a«\n  »```\n  x", "Backspace")).toBe("- a‸\n  ```\n  x");
  });

  it("keeps an empty item before an indented fence", () => {
    const doc = "-‸\n    ```\n    c\n    ```";
    for (const key of ["Enter", "Backspace"]) expect(pressing(doc, key), key).toBe(doc);
  });
});

describe("Enter at the start of an ordered task item's text", () => {
  it("numbers the items after it on", () => {
    expect(pressing("1. a\n2. [ ] ‸b\n3. c", "Enter")).toBe("1. a\n2. [ ] \n3. [ ] ‸b\n4. c");
  });
});

describe("Backspace that collapses an empty fenced block inside an item", () => {
  it("leaves the line after it where it stands", () => {
    expect(pressing("- a\n  ```\n  ‸\n  ```\n- b", "Backspace")).toBe("- a\n‸- b");
  });

  it("keeps the further lines of the item as they were", () => {
    expect(pressing("1. a\n   ```\n   ‸\n   ```\n   c\n2. b", "Backspace")).toBe("1. a\n‸   c\n2. b");
  });
});

