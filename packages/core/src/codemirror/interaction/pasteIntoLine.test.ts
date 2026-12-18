// @vitest-environment jsdom
/**
 * A paste joins the line it lands in. A copied heading (`# Other` from a note,
 * `<h1>Other</h1>` from a web page) pasted beside a heading's text adds its
 * words to that heading, not a stray `#`. A copied whole line pasted at a
 * heading's start goes in above it, so the heading keeps its text.
 */
import { afterEach, describe, expect, it } from "vitest";

import { marked, mount, paste, unmount } from "../lineKeys/drive";
import type { EditorView } from "@codemirror/view";

let view: EditorView | null = null;
afterEach(() => {
  if (view) unmount(view);
  view = null;
});

const LEVELS = [1, 2, 3, 4, 5, 6].map((level) => "#".repeat(level));
const COPIED_HEADINGS = [
  ["markdown", { text: "# Other" }],
  ["web page", { text: "Other", html: "<meta charset='utf-8'><h2>Other</h2>" }],
] as const;

describe("a copied heading pasted into a heading's text", () => {
  for (const marks of LEVELS) {
    for (const [source, clip] of COPIED_HEADINGS) {
      it(`${marks}: at the start, from a ${source}`, () => {
        view = mount(`${marks} ‸Heading`);
        paste(view, clip);
        expect(marked(view)).toBe(`${marks} Other‸Heading`);
      });
      it(`${marks}: in the middle, from a ${source}`, () => {
        view = mount(`${marks} Hea‸ding`);
        paste(view, clip);
        expect(marked(view)).toBe(`${marks} HeaOther‸ding`);
      });
      it(`${marks}: at the end, from a ${source}`, () => {
        view = mount(`${marks} Heading‸\n\nBody`);
        paste(view, clip);
        expect(marked(view)).toBe(`${marks} HeadingOther‸\n\nBody`);
      });
    }
  }

  it("over selected heading text", () => {
    view = mount("# «Head»ing");
    paste(view, { text: "## Other" });
    expect(marked(view)).toBe("# Other‸ing");
  });

  it("into an empty heading", () => {
    view = mount("# ‸");
    paste(view, { text: "# Other" });
    expect(marked(view)).toBe("# Other‸");
  });

  it("keeps the lines after the first as they were copied", () => {
    view = mount("# Heading‸");
    paste(view, { text: "# Other\n\n- item" });
    expect(marked(view)).toBe("# HeadingOther\n\n- item‸");
  });
});

describe("a copied line pasted into other text", () => {
  it("a heading joins a list item's text", () => {
    view = mount("- it‸em");
    paste(view, { text: "# Other" });
    expect(marked(view)).toBe("- itOther‸em");
  });

  it("a list item joins a quote's text", () => {
    view = mount("> quo‸te");
    paste(view, { text: "- Other" });
    expect(marked(view)).toBe("> quoOther‸te");
  });

  it("a heading joins a paragraph's text", () => {
    view = mount("Hel‸lo");
    paste(view, { text: "# Other" });
    expect(marked(view)).toBe("HelOther‸lo");
  });
});

describe("a copied whole line pasted at a heading's start", () => {
  it("a paragraph goes in above the heading", () => {
    view = mount("# ‸Heading");
    paste(view, { text: "Body line\n" });
    expect(marked(view)).toBe("Body line\n# ‸Heading");
  });

  it("a heading goes in above the heading", () => {
    view = mount("## ‸Heading");
    paste(view, { text: "# Other\n" });
    expect(marked(view)).toBe("# Other\n## ‸Heading");
  });
});

describe("a paste that keeps its markers", () => {
  it("at the start of a line of plain text", () => {
    view = mount("‸Hello");
    paste(view, { text: "- one\n- two" });
    expect(marked(view)).toBe("- one\n- two‸Hello");
  });

  it("at the start of a quote", () => {
    view = mount("> ‸");
    paste(view, { text: "- one" });
    expect(marked(view)).toBe("> - one‸");
  });

  it("on an empty line", () => {
    view = mount("Above\n\n‸\n\nBelow");
    paste(view, { text: "# Other" });
    expect(marked(view)).toBe("Above\n\n# Other‸\n\nBelow");
  });

  it("in code", () => {
    view = mount("```\nco‸de\n```");
    paste(view, { text: "# Other" });
    expect(marked(view)).toBe("```\nco# Other‸de\n```");
  });

  it("plain text at a heading's end", () => {
    view = mount("# Heading‸");
    paste(view, { text: " more" });
    expect(marked(view)).toBe("# Heading more‸");
  });

  it("a hashtag", () => {
    view = mount("# Heading ‸");
    paste(view, { text: "#tag" });
    expect(marked(view)).toBe("# Heading #tag‸");
  });
});
