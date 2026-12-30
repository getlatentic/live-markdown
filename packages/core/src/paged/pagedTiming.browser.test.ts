/**
 * @browser: what the user does while a paged view waits for its source. The
 * source answers only when it is let.
 */
import { afterEach, describe, expect, it } from "vitest";

import { undo } from "../codemirror/undo";
import { memorySource, type MemorySource } from "./memorySource";
import { createPagedMarkdownView, type PagedMarkdownView } from "./pagedView";
import type { PagedWindow } from "./source";

const section = (n: number): string => `## Section ${n} é\n\nA paragraph of text for section ${n}, long enough to wrap now and then on a narrow page.\n\n`;
const TEXT = Array.from({ length: 16_000 }, (_, n) => section(n)).join("");
const MB = 1024 * 1024;

let source: MemorySource;
let paged: PagedMarkdownView;
let host: HTMLElement;
let failed: unknown;
/** Runs in front of each answer. */
let before: (asked: "window" | "windowBefore") => void;

async function mounted(): Promise<void> {
  before = () => {};
  source = memorySource(TEXT);
  const { window, windowBefore } = source;
  const slowly = async (asked: "window" | "windowBefore", answer: Promise<PagedWindow>): Promise<PagedWindow> => {
    const text = await answer;
    before(asked);
    return text;
  };
  source.window = (around, target) => slowly("window", window(around, target));
  source.windowBefore = (end, target) => slowly("windowBefore", windowBefore(end, target));
  host = document.body.appendChild(document.createElement("div"));
  host.style.cssText = "height:600px;width:800px;display:flex;flex-direction:column";
  paged = createPagedMarkdownView(host, source, { onEditFailed: (error) => (failed = error) });
  await paged.settled();
}

afterEach(() => {
  paged.destroy();
  host.remove();
});

const type = (at: number, text: string): void => paged.view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length } });

function expectHeldIsTheFile(): void {
  const { from, to } = paged.held();
  expect(paged.view.state.doc.toString() === source.read(from, to)).toBe(true);
  expect(paged.size()).toBe(source.size);
}

/** Puts in more than is brought in to undo, and goes far away. */
async function pastedAndLeft(): Promise<string> {
  const block = section(0).repeat(Math.floor((3 * MB) / section(0).length));
  type(0, block);
  await paged.jumpTo(source.size);
  await paged.settled();
  return block;
}

describe("while a paged view waits", () => {
  it("a second undo takes the step before, not the same one again", async () => {
    await mounted();
    await paged.jumpTo(source.size);
    await paged.settled();
    const end = paged.view.state.doc.length;
    type(end, "First.\n\n");
    type(end - 200, "Second.");
    await paged.jumpTo(0);
    await paged.settled();
    // Near the end of the file, the text above the place is fetched too.
    before = (asked) => {
      if (asked !== "windowBefore") return;
      before = () => {};
      undo(paged.view);
    };
    undo(paged.view);
    await paged.settled();
    expect(source.text() === TEXT).toBe(true);
    expectHeldIsTheFile();
  }, 60_000);

  it("an edit no filter sees does not go into text that is being replaced", async () => {
    await mounted();
    await pastedAndLeft();
    before = () => {
      before = () => {};
      paged.view.dispatch({ changes: { from: 10, insert: "lost" }, filter: false });
    };
    undo(paged.view);
    await paged.settled();
    expect(source.text() === TEXT).toBe(true);
    expectHeldIsTheFile();
  }, 60_000);

  it("an undo made in the file puts the caret where it was", async () => {
    await mounted();
    const at = paged.view.state.doc.toString().indexOf("Section 7 é");
    paged.view.dispatch({ selection: { anchor: at } });
    paged.view.dispatch({ changes: { from: at, insert: section(0).repeat(Math.floor((3 * MB) / section(0).length)) } });
    await paged.jumpTo(source.size);
    await paged.settled();
    undo(paged.view);
    await paged.settled();
    expect(source.text() === TEXT).toBe(true);
    const { main } = paged.view.state.selection;
    expect(paged.view.state.doc.lineAt(main.head).text).toBe("## Section 7 é");
  }, 60_000);

  it("a caret at the end of what is held stays there as the next text is added", async () => {
    await mounted();
    await paged.jumpTo(1_000_000);
    const { doc } = paged.view.state;
    const last = doc.sliceString(doc.length - 60);
    paged.view.dispatch({ selection: { anchor: doc.length }, scrollIntoView: true });
    const { to } = paged.held();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await paged.settled();
    expect(paged.held().to).toBeGreaterThan(to);
    const { head } = paged.view.state.selection.main;
    expect(paged.view.state.sliceDoc(head - 60, head)).toBe(last);
  }, 60_000);

  it("what is typed as an undo made in the file ends goes where the caret was", async () => {
    await mounted();
    await paged.jumpTo(source.size);
    await paged.settled();
    const { doc } = paged.view.state;
    const at = doc.toString().lastIndexOf("Section 15990 é");
    paged.view.dispatch({ selection: { anchor: at } });
    paged.view.dispatch({ changes: { from: at, insert: section(0).repeat(Math.floor((3 * MB) / section(0).length)) } });
    await paged.jumpTo(0);
    await paged.settled();
    // Near the end of the file, the text above the place is fetched too.
    before = (asked) => {
      if (asked !== "windowBefore") return;
      before = () => {};
      type(paged.view.state.selection.main.head, "typed ");
    };
    undo(paged.view);
    await paged.settled();
    expect(source.text() === TEXT.replace("Section 15990 é", "typed Section 15990 é")).toBe(true);
    const { head } = paged.view.state.selection.main;
    expect(paged.view.state.sliceDoc(head - 6, head + 7)).toBe("typed Section");
  }, 60_000);

  it("a host is told when the place of an undo can not be read", async () => {
    await mounted();
    await pastedAndLeft();
    failed = null;
    before = () => {
      throw new Error("gone");
    };
    undo(paged.view);
    await paged.sent();
    expect(String(failed)).toContain("gone");
  }, 60_000);
});
