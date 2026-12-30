/**
 * @browser: undo in a file shown a few windows at a time, and how much of the
 * file is held as text is put in. What is held moves with the page.
 */
import { afterEach, describe, expect, it } from "vitest";

import { redo, undo } from "../codemirror/undo";
import { memorySource, type MemorySource } from "./memorySource";
import { createPagedMarkdownView, type PagedMarkdownView } from "./pagedView";

const section = (n: number): string => `## Section ${n} é\n\nA paragraph of text for section ${n}, with **bold** and \`code\`, long enough to wrap now and then on a narrow page.\n\n`;
const TEXT = Array.from({ length: 16_000 }, (_, n) => section(n)).join("");
const MB = 1024 * 1024;
/** Five windows, what one overshoots, and the room to put text in. */
const MOST_HELD = 2.75 * MB;

let source: MemorySource;
let paged: PagedMarkdownView;
let host: HTMLElement;

async function mounted(): Promise<PagedMarkdownView> {
  source = memorySource(TEXT);
  host = document.body.appendChild(document.createElement("div"));
  host.style.cssText = "height:600px;width:800px;display:flex;flex-direction:column";
  paged = createPagedMarkdownView(host, source);
  await paged.settled();
  return paged;
}

afterEach(() => {
  paged.destroy();
  host.remove();
});

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

function expectHeldIsTheFile(): void {
  const { from, to } = paged.held();
  expect(to - from).toBeLessThanOrEqual(MOST_HELD);
  expect(paged.view.state.doc.toString() === source.read(from, to)).toBe(true);
  expect(paged.size()).toBe(source.size);
}

/** Takes section 5 out, near the top of the file. */
async function withoutSection5(): Promise<string> {
  const at = paged.view.state.doc.toString().indexOf("## Section 5 é");
  paged.view.dispatch({ selection: { anchor: at } });
  paged.view.dispatch({ changes: { from: at, to: at + section(5).length }, userEvent: "delete.selection" });
  await paged.sent();
  return source.text();
}

const moves: [string, () => Promise<void>][] = [
  ["a jump", () => paged.jumpTo(1_500_000)],
  [
    "scrolling until the place is let go of",
    async () => {
      while (paged.held().from === 0) {
        paged.view.scrollDOM.scrollTop += 40_000;
        await frame();
        await paged.settled();
      }
    },
  ],
];

describe("undo in a file shown a few windows at a time", () => {
  it.each(moves)("puts text back where it was after %s, and shows it", async (_, move) => {
    await mounted();
    const without = await withoutSection5();
    await move();
    await paged.settled();
    expect(undo(paged.view)).toBe(true);
    await paged.settled();
    expect(source.text() === TEXT).toBe(true);
    expectHeldIsTheFile();
    const { main } = paged.view.state.selection;
    expect(paged.view.state.doc.lineAt(main.head).text).toBe("## Section 5 é");
    expect(paged.view.coordsAtPos(main.head)).not.toBeNull();
    await move();
    await paged.settled();
    expect(redo(paged.view)).toBe(true);
    await paged.settled();
    expect(source.text() === without).toBe(true);
    expectHeldIsTheFile();
  }, 60_000);

  it("leaves alone what is typed while it goes back to its place", async () => {
    await mounted();
    await withoutSection5();
    await paged.jumpTo(1_500_000);
    await paged.settled();
    undo(paged.view);
    paged.view.dispatch({ changes: { from: paged.view.state.selection.main.head, insert: "typed" }, userEvent: "input.type" });
    await paged.settled();
    expect(source.text()).toContain("typed");
    expect(source.text()).not.toContain("## Section 5 é");
    expectHeldIsTheFile();
  }, 60_000);

  it("keeps the caret on its line when more of the file is held above it", async () => {
    await mounted();
    await paged.jumpTo(1_500_000);
    const caretLine = paged.view.state.doc.line(1).text;
    paged.view.dispatch({ selection: { anchor: 0 } });
    const { from } = paged.held();
    await paged.settled();
    expect(paged.held().from).toBeLessThan(from);
    expect(paged.view.state.doc.lineAt(paged.view.state.selection.main.head).text).toBe(caretLine);
  }, 60_000);

  it("ends on the text there was, through any run of edits, moves, undo and redo", async () => {
    await mounted();
    let seed = 7;
    const random = (below: number): number => (seed = (seed * 48_271) % 2_147_483_647) % below;
    const texts = ["é", "word ", "\n\nA new line 😀.\n\n", "x".repeat(300_000)];
    for (let step = 0; step < 120; step++) {
      const { doc } = paged.view.state;
      const what = random(10);
      if (what < 5) {
        const line = doc.line(1 + random(doc.lines));
        const { to } = random(6) === 0 ? doc.line(Math.min(doc.lines, line.number + 2000)) : line;
        paged.view.dispatch({ changes: { from: line.from, to: random(2) === 0 ? to : line.from, insert: texts[random(random(5) === 0 ? 4 : 3)] }, userEvent: random(2) === 0 ? "input.type" : "input.paste" });
      } else if (what < 7) undo(paged.view);
      else if (what < 8) redo(paged.view);
      else if (what < 9) void paged.jumpTo(random(source.size));
      else paged.view.scrollDOM.scrollTop += random(80_000) - 40_000;
      if (random(3) === 0) await frame();
      if (step % 10 === 9) {
        await paged.settled();
        expectHeldIsTheFile();
      }
    }
    await paged.settled();
    const last = source.text();
    let steps = 0;
    for (; undo(paged.view); steps++) await paged.settled();
    expect(source.text() === TEXT).toBe(true);
    expect(steps).toBeGreaterThan(20);
    for (; steps > 0; steps--) {
      expect(redo(paged.view)).toBe(true);
      await paged.settled();
    }
    expect(source.text() === last).toBe(true);
  }, 180_000);
});

describe("text put in a file shown a few windows at a time", () => {
  const pasted = "## Pasted\n\nSome words that are pasted in here.\n\n";
  /** Pastes at the caret, as the user does. */
  const paste = (text: string): void => {
    const { head } = paged.view.state.selection.main;
    paged.view.dispatch({ changes: { from: head, insert: text }, selection: { anchor: head + text.length }, scrollIntoView: true, userEvent: "input.paste" });
  };

  it("does not add to what is held, however much it is", async () => {
    await mounted();
    const block = pasted.repeat(Math.floor(MB / 2 / pasted.length));
    for (let n = 0; n < 12; n++) {
      paste(block);
      await paged.settled();
      expectHeldIsTheFile();
      const { head } = paged.view.state.selection.main;
      expect(paged.view.coordsAtPos(head), `the caret after paste ${n}`).not.toBeNull();
    }
    expect(source.text() === block.repeat(12) + TEXT).toBe(true);
    for (let n = 0; n < 12; n++) {
      expect(undo(paged.view)).toBe(true);
      await paged.settled();
    }
    expect(source.text() === TEXT).toBe(true);
    expectHeldIsTheFile();
  }, 120_000);

  it("leaves the page where it is as the rest is let go of", async () => {
    await mounted();
    const block = pasted.repeat(Math.floor((3 * MB) / pasted.length));
    const { head } = paged.view.state.selection.main;
    paged.view.dispatch({ changes: { from: head, insert: block }, selection: { anchor: head + block.length }, scrollIntoView: true, userEvent: "input.paste" });
    await frame();
    const top = (): number => paged.view.coordsAtPos(paged.view.state.selection.main.head)!.top;
    const before = top();
    await paged.settled();
    expect(paged.held().to - paged.held().from).toBeLessThanOrEqual(MOST_HELD);
    expect(Math.abs(top() - before)).toBeLessThan(2);
    paged.view.dispatch(paged.view.state.replaceSelection("typed"));
    await paged.sent();
    // The caret was at the heading below what was pasted.
    expect(source.text() === `${block}## typed${TEXT.slice(3)}`).toBe(true);
    // More than is held at once: taken back in the file.
    undo(paged.view);
    undo(paged.view);
    await paged.settled();
    expect(source.text() === TEXT).toBe(true);
    expectHeldIsTheFile();
    expect(paged.view.state.doc.line(1).text).toBe("## Section 0 é");
  }, 60_000);
});
