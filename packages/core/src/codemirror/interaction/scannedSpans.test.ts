// @vitest-environment jsdom
/** Wikilinks and highlights, which the parser does not read, are cut and
 *  joined as bold and links are; so is what a selection takes across spans,
 *  and a link whose address runs on to the next line. */

import { describe, expect, it } from "vitest";

import { highlightExtension, wikilinkExtension } from "../extensions";
import { marked, mount, paste, press, type, unmount } from "../lineKeys/drive";
import { seen } from "../seen/seen";

function after(doc: string, act: (view: ReturnType<typeof mount>) => void): { doc: string; seen: string } {
  const view = mount(doc, [wikilinkExtension, highlightExtension]);
  try {
    act(view);
    return { doc: marked(view), seen: seen(view) };
  } finally {
    unmount(view);
  }
}
const pressing = (doc: string, ...keys: Parameters<typeof press>[1][]) => after(doc, (view) => keys.forEach((key) => press(view, key)));

const SHIFT_ENTER = { key: "Enter", shift: true };

describe("Enter in a highlight or a wikilink", () => {
  it.each([
    ["- a ==hi‸gh== z", "- a ==hi==\n- ==‸gh== z"],
    ["a ==hi‸gh== z", "a ==hi==\n==‸gh== z"],
    ["- ==**bo‸ld**==", "- ==**bo**==\n- ==**‸ld**=="],
    ["- a ==high‸== z", "- a ==high==\n- ‸z"],
    ["- [[note|la‸bel]]", "- [[note|la]]\n- [[note|‸bel]]"],
    ["- a [[no‸te]] z", "- a [[note|no]]\n- [[note|‸te]] z"],
    ["- [[no‸te|]]", "- [[note|no]]\n- [[note|‸te]]"],
    ["- **a [[no‸te]]**", "- **a [[note|no]]**\n- **[[note|‸te]]**"],
    ["- `[[no‸te]]`", "- `[[no`\n- `‸te]]`"],
  ])("%s", (before, expected) => {
    expect(pressing(before, "Enter").doc).toBe(expected);
  });

  it("Shift-Enter closes it too: neither runs on to the next line", () => {
    expect(pressing("a ==hi‸gh== z", SHIFT_ENTER).doc).toMatch(/^a ==hi== *\\?\n==‸gh== z$/);
    expect(pressing("a [[no‸te]] z", SHIFT_ENTER).doc).toMatch(/^a \[\[note\|no\]\] *\\?\n\[\[note\|‸te\]\] z$/);
  });
});

describe("Backspace", () => {
  it.each([
    ["- a ==hi==\n- ==‸gh== z", "- a ==hi‸gh== z"],
    ["- [[note|no]]\n- [[note|‸te]]", "- [[note|no‸te]]"],
    ["- [[no]]\n- [[‸te]]", "- [[no]]‸[[te]]"],
  ])("joins %j", (before, expected) => {
    expect(pressing(before, "Backspace", "Backspace").seen).toBe(pressing(expected).seen);
  });

  it.each(["a ==x‸== z", "a [[x‸]] z", "a [[note|x‸]] z"])("on the last letter of %s takes the markers", (before) => {
    expect(pressing(before, "Backspace").doc).toBe("a ‸ z");
  });
});

/** A letter of a line that has text in it, and whether the reader sees it. */
const HIDDEN = /^(?:- |# )|\(u\)|\[\[e\||[^a-z! ]/g;
const seenAt = (line: string): number[] => {
  const hidden = new Set([...line.matchAll(HIDDEN)].flatMap((match) => [...match[0]].map((_, i) => match.index + i)));
  return [...line].flatMap((_, i) => (hidden.has(i) ? [] : [i]));
};

describe("a selection taken across spans", () => {
  const EDITS: Record<string, [act: (view: ReturnType<typeof mount>) => unknown, instead: string]> = {
    Backspace: [(view) => press(view, "Backspace"), ""],
    Delete: [(view) => press(view, "Delete"), ""],
    cut: [(view) => view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.cut" }), ""],
    typing: [(view) => type(view, "Q"), "Q"],
    paste: [(view) => paste(view, { text: "Q" }), "Q"],
  };

  it.each(["**ab** x **cd**", "- **ab** x **cd**", "# a **bc** d", "**ab** *cd* e", "a ==bc== d **ef**", "`ab` c `de`", "[ab](u) c **de**", "**a *bc* d** e", "***ab*** c ***de***", "~~ab~~ [[cd]] [[e|fg]]", "a**b!** c **!d**e", "~~!a!~~ b", "_ab_ c __de__", "**[a](u)!** b", "`a` b ``c``", "**`a`** b **==c==**", "a **b ~~c!~~** d"])("leaves the rest as it looked: %s", (line) => {
    const places = seenAt(line);
    const wrong: string[] = [];
    const whole = after(`‸${line}`, () => undefined).seen;
    const letters = places.filter((i) => line[i] !== " ");
    for (const [i, from] of places.entries()) {
      for (const to of places.slice(i)) {
        const selection = `${line.slice(0, from)}«${line.slice(from, to + 1)}»${line.slice(to + 1)}`;
        const expected = (instead: string) => letters.filter((at) => at < from).map((at) => line[at]).join("") + instead + letters.filter((at) => at > to).map((at) => line[at]).join("");
        expect(letters.map((at) => line[at]).join("")).toBe(whole);
        for (const [name, [act, instead]] of Object.entries(EDITS)) {
          const result = after(selection, act);
          if (result.seen !== expected(instead)) wrong.push(`${name} ${selection} -> ${result.doc} shows ${result.seen}, not ${expected(instead)}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it.each([
    ["**a«b** x» z", "**aQ‸** z"],
    ["x «y **a»b**", "x Q‸**b**"],
    ["**«ab»** z", "**Q‸** z"],
    ["**a«b** x **c»d**", "**aQ‸d**"],
  ])("text typed over %s takes the style it starts in", (before, expected) => {
    expect(after(before, (view) => type(view, "Q")).doc).toBe(expected);
  });
});

describe("a link whose title is on the next line", () => {
  const LINK = 'a [li‸](u\n"t") z';

  it("lets no caret into the title", () => {
    expect(after(LINK, (view) => { press(view, "ArrowRight"); type(view, "Q"); }).doc).toBe('a [li](u\n"t")Q‸ z');
  });

  it("stays a link when its two lines are joined", () => {
    expect(pressing('a [li](u\n"t")‸ z', "Backspace").seen).toBe("aliz");
    expect(pressing(LINK, "Delete").seen).toBe("aliz");
  });
});
