// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { parseWhole } from "../core/editorTestHarness";
import { editingStack } from "../editingStack";
import { marked, mount, press, pressing, unmount } from "../lineKeys/drive";
import { seen } from "../seen/seen";

const SHIFT_ENTER = { key: "Enter", shift: true };

describe("Enter inside styled text, where the next line is a block of its own", () => {
  it.each([
    ["- **bo‸ld**", "- **bo**\n- **‸ld**"],
    ["1. *a‸b*", "1. *a*\n2. *‸b*"],
    ["- `co‸de`", "- `co`\n- `‸de`"],
    ["- ~~st‸ruck~~", "- ~~st~~\n- ~~‸ruck~~"],
    ["- a [li‸nk](u \"t\") z", "- a [li](u \"t\")\n- [‸nk](u \"t\") z"],
    ["- ***bo‸th***", "- ***bo***\n- ***‸th***"],
    ["- [**li‸nk**](u)", "- [**li**](u)\n- [**‸nk**](u)"],
    ["- [x] **ta‸sk**", "- [x] **ta**\n- [ ] **‸sk**"],
    ["# **bo‸ld**", "# **bo**\n**‸ld**"],
    ["- # **bo‸ld**", "- # **bo**\n- **‸ld**"],
    ["> # **bo‸ld**", "> # **bo**\n> **‸ld**"],
  ])("closes it and opens it again: %s", (before, after) => {
    expect(pressing(before, "Enter")).toBe(after);
  });

  it("puts the markers against the text, not the space at the break", () => {
    expect(pressing("- **a ‸b**", "Enter")).toBe("- **a**\n- **‸b**");
    expect(pressing("# **a‸ b**", "Enter")).toBe("# **a**\n**‸b**");
  });

  it("breaks outside the markers at the edge of the text", () => {
    expect(pressing("- **bold‸**", "Enter")).toBe("- **bold**\n- ‸");
    expect(pressing("- [li‸](u) z", "Enter")).toBe("- [li](u)\n- ‸z");
    expect(pressing("- a **‸bold**", "Enter")).toBe("- a\n- ‸**bold**");
  });
});

describe("Enter over a selection that cuts styled text", () => {
  it("closes what it starts in and opens what it ends in", () => {
    expect(pressing("# **a«b** x *c»d*", "Enter")).toBe("# **a**\n*‸d*");
    expect(pressing("**a«b** x *c»d*", "Enter")).toBe("**a**\n*‸d*");
    expect(pressing("- **a«b\n  c»d**", "Enter")).toBe("- **a**\n- **‸d**");
  });

  it("leaves a paragraph's bold, which goes on past the break, as it is", () => {
    expect(pressing("**a«b»c**", "Enter")).toBe("**a\n‸c**");
  });
});

describe("Shift-Enter", () => {
  it("breaks outside the markers at the edge of the text", () => {
    expect(pressing("a **bold‸** z", SHIFT_ENTER)).toBe("a **bold**\n‸z");
    expect(pressing("a **‸bold** z", SHIFT_ENTER)).toBe("a \n‸**bold** z");
  });

  it("closes and opens a heading's bold, and leaves a paragraph's", () => {
    expect(pressing("# **bo‸ld**", SHIFT_ENTER)).toBe("# **bo**\n**‸ld**");
    expect(pressing("a **bo‸ld** z", SHIFT_ENTER)).toBe("a **bo\n‸ld** z");
  });
});

describe("a delete that brings two halves of styled text together", () => {
  it.each(["# **bo‸ld**", "- **bo‸ld**", "- a [li‸nk](u) z", "- `co‸de`", "- ***bo‸th***", "- [ ] **ta‸sk**", "1. *a‸b*"])("Backspace undoes Enter: %s", (before) => {
    const view = mount(before);
    try {
      const was = seen(view);
      press(view, "Enter");
      for (let presses = 0; view.state.doc.lines > 1 && presses < 3; presses++) {
        press(view, "Backspace");
        expect(seen(view)).toBe(was);
      }
      expect(marked(view)).toBe(before);
    } finally {
      unmount(view);
    }
  });

  it("joins them on Delete, and where the text between them goes", () => {
    expect(pressing("- **bo**‸\n- **ld**", "Delete")).toBe("- **bo‸ld**");
    expect(pressing("**a** ‸**b**", "Backspace")).toBe("**a‸b**");
  });

  it("keeps two links to different places apart", () => {
    expect(pressing("[a](u) ‸[b](v)", "Backspace")).toBe("[a](u)‸[b](v)");
  });
});

describe("the arrow keys at a link's end", () => {
  it("pass its hidden address in one step", () => {
    expect(pressing("a [li‸](u \"t\") z", "ArrowRight")).toBe("a [li](u \"t\") ‸z");
  });
});

describe("Enter in text that needs more than its markers", () => {
  it("keeps a backtick at the split apart from the code's own", () => {
    expect(pressing("- `` a`‸b ``", "Enter")).toBe("- `` a` ``\n- `` ‸b ``");
    expect(pressing("# `` a‸`b ``", "Enter")).toBe("# `` a ``\n`` ‸`b ``");
  });

  it("gives both halves of a reference link their reference", () => {
    expect(pressing("- [li‸nk][r]\n\n[r]: u", "Enter")).toBe("- [li][r]\n- [‸nk][r]\n\n[r]: u");
  });

  it.each([
    ["# a‸b #", "# a\n‸b"],
    ["# **bo‸ld** ##", "# **bo**\n**‸ld**"],
    ["- # a‸b #", "- # a\n- ‸b"],
    ["- # ‸ab #", "- \n- # ‸ab #"],
  ])("leaves a heading's closing hashes behind: %s", (before, after) => {
    expect(pressing(before, "Enter").replace(/^-$/m, "- ")).toBe(after);
  });
});

describe("what a second look found", () => {
  it.each([
    ["# ``a`‸b``", "# `` a`‸b ``"],
    ["# ``a‸`b``", "# ``a‸`b``"],
  ])("Backspace gives split code its text back: %s", (before, after) => {
    expect(pressing(before, "Enter", "Backspace")).toBe(after);
  });

  it.each([
    ["- # ab ‸##", "Enter", "- # ab\n- ‸"],
    ["# ab‸cd ##", { key: "Enter", shift: true }, "# ab\n‸cd"],
    ["- [te‸xt][]\n\n[text]: u", "Enter", "- [te][text]\n- [‸xt][text]\n\n[text]: u"],
    ["- [te‸xt]\n\n[text]: u", "Enter", "- [te][text]\n- [‸xt][text]\n\n[text]: u"],
  ] as const)("%s", (before, key, after) => {
    expect(pressing(before, key)).toBe(after);
  });
});

describe("while the markers show", () => {
  /** The document after a key, in an editor that hides nothing. */
  function pressingRaw(doc: string, anchor: number, head: number, key: Parameters<typeof press>[1]): string {
    const view = new EditorView({ state: EditorState.create({ doc, selection: { anchor, head }, extensions: editingStack }) });
    parseWhole(view);
    press(view, key);
    const text = view.state.doc.toString();
    view.destroy();
    return text;
  }

  it.each([
    ["**bold**", 2, 6, "**\n**"],
    ["[link](http://x.y)", 1, 5, "[\n](http://x.y)"],
    ["- a `code` z", 5, 9, "- a `\n- ` z"],
    ["**bold**", 6, 6, "**bold\n**"],
    ["# **bold**", 6, 6, "# **bo\nld**"],
  ])("Enter takes the selected text and no more: %s", (doc, from, to, after) => {
    expect(pressingRaw(doc, from, to, "Enter")).toBe(after);
  });
});
