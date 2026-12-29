// @vitest-environment jsdom
import { history, undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";

import { NoteForTests } from "./noteForTests";
import { SharedDocument, type SharedDocumentEvents } from "./sharedDocument";

// jsdom lays nothing out.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

const open: { view: EditorView; doc: SharedDocument }[] = [];

function editor(note: NoteForTests, events?: SharedDocumentEvents) {
  return show(new SharedDocument(note.attach(), events));
}

function show(doc: SharedDocument) {
  const view = new EditorView({ state: doc.stateFor({}, () => [history()]) });
  doc.shownIn(view);
  open.push({ view, doc });
  return { doc, view, text: () => view.state.doc.toString(), type: (from: number, insert: string, to = from) => view.dispatch({ changes: { from, to, insert }, userEvent: "input.type" }) };
}

function closeAll(): void {
  for (const { view, doc } of open.splice(0)) {
    doc.close();
    view.destroy();
  }
}

afterEach(closeAll);

describe("a document shared by two editors", () => {
  it("shows in one what is typed in the other", async () => {
    const note = new NoteForTests("Bọ́lá\n");
    const [a, b] = [editor(note), editor(note)];
    a.type(0, "Ṣé ");
    await note.deliverAll();
    expect([a.text(), b.text(), note.body.toString()]).toEqual(Array(3).fill("Ṣé Bọ́lá\n"));
  });

  it("keeps both edits typed at once, and undoes only its own", async () => {
    const note = new NoteForTests("one two");
    const [a, b] = [editor(note), editor(note)];
    a.type(0, "A ");
    b.type(7, " B");
    await note.deliverAll();
    expect(note.refused).toBeGreaterThan(0);
    expect([a.text(), b.text(), note.body.toString()]).toEqual(Array(3).fill("A one two B"));
    undo(a.view);
    await note.deliverAll();
    expect([a.text(), b.text(), note.body.toString()]).toEqual(Array(3).fill("one two B"));
  });

  it("goes on in step while another document is on screen", async () => {
    const note = new NoteForTests("text");
    const [a, b] = [editor(note), editor(note)];
    a.type(4, " typed");
    a.doc.hide(a.view);
    b.type(0, "The ");
    await note.deliverAll();
    expect(a.doc.isSettled).toBe(true);
    expect([a.doc.body, b.text(), note.body.toString()]).toEqual(Array(3).fill("The text typed"));
  });

  it("takes an edit from the host as if it were typed, on screen or not", async () => {
    const note = new NoteForTests("one two");
    const [a, b] = [editor(note), editor(note)];
    a.doc.edit({ from: 0, to: 3, insert: "1" });
    a.doc.hide(a.view);
    a.doc.edit({ from: 5, insert: "!" });
    await note.deliverAll();
    expect([a.doc.body, b.text(), note.body.toString()]).toEqual(Array(3).fill("1 two!"));
    const again = show(a.doc);
    undo(again.view);
    await note.deliverAll();
    expect(b.text()).toBe("1 two");
  });

  it("tells of new front matter once", async () => {
    const note = new NoteForTests("text", "---\na: 1\n---\n");
    const heads: string[] = [];
    const { doc } = editor(note, { onHead: (head) => heads.push(head) });
    note.setHead("---\na: 2\n---\n");
    await note.deliverAll();
    expect(heads).toEqual(["---\na: 2\n---\n"]);
    expect(doc.head).toBe("---\na: 2\n---\n");
  });

  it.each([
    ["the edits it missed", Infinity],
    ["the whole text", 0],
  ])("sends no edit twice when an answer was lost, and is told %s", async (_name, kept) => {
    const note = new NoteForTests("text");
    const copy = note.attach();
    let isLost = true;
    const { view, text } = show(new SharedDocument({
      ...copy,
      push: async (...edits) => {
        const answer = await copy.push(...edits);
        if (!isLost) return answer;
        isLost = false;
        throw new Error("lost");
      },
      listen: () => () => {},
    }));
    view.dispatch({ changes: { from: 4, insert: "1" }, userEvent: "input.type" });
    await note.deliverAll();
    note.kept = kept;
    note.outside({ from: 0, insert: "New " });
    view.dispatch({ changes: { from: 5, insert: "2" }, userEvent: "input.type" });
    await note.deliverAll();
    expect([text(), note.body.toString()]).toEqual(["New text12", "New text12"]);
    expect(note.startedAgain > 0).toBe(kept === 0);
    undo(view);
    await note.deliverAll();
    expect(note.body.toString()).toBe("New text");
  });

  it("takes nothing in between two letters of an input method typed at once", async () => {
    const note = new NoteForTests("text");
    const { view, text } = editor(note);
    const compose = (step: string) => view.contentDOM.dispatchEvent(new CompositionEvent(`composition${step}`, { bubbles: true }));
    compose("start");
    compose("end");
    compose("start");
    await new Promise((resume) => setTimeout(resume, 100));
    note.outside({ from: 0, insert: "New " });
    await note.deliverAll();
    expect(text()).toBe("text");
    compose("end");
    await new Promise((resume) => setTimeout(resume, 100));
    await note.deliverAll();
    expect(text()).toBe("New text");
  });

  it("goes on in the second view when the first lets it go", async () => {
    const note = new NoteForTests("text");
    const { doc, view } = editor(note);
    const second = new EditorView({ state: doc.stateFor({}, () => []) });
    doc.shownIn(second);
    doc.hide(view);
    second.dispatch({ changes: { from: 4, insert: " typed" } });
    await note.deliverAll();
    expect(note.body.toString()).toBe("text typed");
    second.destroy();
  });

  it("keeps what is typed between two edits it missed in its place, and can undo it", async () => {
    const note = new NoteForTests("top\nmiddle\nbottom");
    note.kept = 0;
    const { type, view, text } = show(new SharedDocument({ ...note.attach(), listen: () => () => {} }));
    type(10, " typed");
    await note.deliverAll();
    note.outside([{ from: 0, to: 3, insert: "TOP" }, { from: 17, to: 23, insert: "BOTTOM" }]);
    view.dispatch({ selection: { anchor: 7 } });
    type(16, "!");
    await note.deliverAll();
    expect([text(), note.body.toString()]).toEqual(Array(2).fill("TOP\nmiddle typed!\nBOTTOM"));
    expect(view.state.selection.main.head).toBe(7);
    undo(view);
    undo(view);
    await note.deliverAll();
    expect(note.body.toString()).toBe("TOP\nmiddle\nBOTTOM");
  });

  it("takes an edit from the host before it is shown, and none after it is closed", async () => {
    const note = new NoteForTests("text");
    const doc = new SharedDocument(note.attach());
    note.outside({ from: 0, insert: "New " });
    doc.edit({ from: 4, insert: "!" });
    await note.deliverAll();
    expect([doc.body, note.body.toString()]).toEqual(["New text!", "New text!"]);
    const shown = show(doc);
    expect(shown.text()).toBe("New text!");
    undo(shown.view);
    expect(shown.text()).toBe("New text");
    shown.type(8, "!");
    doc.close();
    expect(() => doc.edit({ from: 0, insert: "lost" })).toThrow("closed");
    expect(doc.body).toBe("New text!");
  });

  it("knows that it is behind until it has what it missed", async () => {
    const note = new NoteForTests("text");
    const copy = note.attach();
    let isDown = true;
    const { doc, text } = show(new SharedDocument({ ...copy, since: (version) => (isDown ? Promise.reject(new Error("down")) : copy.since(version)) }));
    note.outside({ from: 0, insert: "New " });
    note.waiting.shift();
    note.outside({ from: 0, insert: "Very " });
    await note.deliverAll();
    expect(doc.isSettled).toBe(false);
    isDown = false;
    void doc.settle();
    await note.deliverAll();
    expect([text(), doc.isSettled]).toEqual(["Very New text", true]);
  });

  it("goes on when the whole text it is sent has only its own edits", async () => {
    const note = new NoteForTests("text");
    note.kept = 0;
    const copy = note.attach();
    let isLost = true;
    const { view, text } = show(new SharedDocument({
      ...copy,
      listen: () => () => {},
      push: async (...edits) => {
        const answer = await copy.push(...edits);
        if (!isLost) return answer;
        isLost = false;
        throw new Error("lost");
      },
    }));
    view.dispatch({ changes: { from: 4, insert: "1" } });
    await note.deliverAll();
    view.dispatch({ changes: { from: 5, insert: "2" } });
    await note.deliverAll();
    note.outside({ from: 0, insert: "New " });
    view.dispatch({ changes: { from: 6, insert: "3" } });
    await note.deliverAll();
    expect([text(), note.body.toString()]).toEqual(["New text123", "New text123"]);
  });

  it("keeps the text when the copy cannot be reached, and pushes it with the next edit", async () => {
    const note = new NoteForTests("text");
    const copy = note.attach();
    let isDown = true;
    const errors: unknown[] = [];
    const { doc, view } = show(new SharedDocument({ ...copy, push: (...edits) => (isDown ? Promise.reject(new Error("down")) : copy.push(...edits)) }, { onError: (error) => errors.push(error) }));
    view.dispatch({ changes: { from: 4, insert: "1" } });
    await note.deliverAll();
    expect(errors).toHaveLength(1);
    expect(doc.isSettled).toBe(false);
    isDown = false;
    view.dispatch({ changes: { from: 5, insert: "2" } });
    await note.deliverAll();
    expect(note.body.toString()).toBe("text12");
  });
});

/** One step of a random run: an edit somewhere, or one waiting message let
 *  through, perhaps twice, perhaps before those in front of it. */
const step = fc.oneof(
  { weight: 4, arbitrary: fc.record({ do: fc.constant("type" as const), who: fc.nat(2), at: fc.nat(), cut: fc.nat(3), text: fc.constantFrom("a", "ẹ́", "\n", "😀", "", "| x |", "word ") }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("outside" as const), at: fc.nat(), cut: fc.nat(4), text: fc.constantFrom("out", "", "\n") }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("undo" as const), who: fc.nat(2) }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("swap" as const), who: fc.nat(2) }) },
  { weight: 12, arbitrary: fc.record({ do: fc.constant("deliver" as const), which: fc.nat() }) },
);

const RUNS = Number(import.meta.env.SHARED_TEXT_RUNS ?? 200);

const SEED = Number(import.meta.env.SHARED_TEXT_SEED ?? 1);

/** Whole characters only, as an editor selects them. */
function range(text: string, at: number, cut: number): { from: number; to: number } {
  const places = [0];
  for (const char of text) places.push(places[places.length - 1] + char.length);
  const first = at % places.length;
  return { from: places[first], to: places[Math.min(places.length - 1, first + cut)] };
}

describe("any run of edits and messages", () => {
  it("ends with one text everywhere, that has every letter typed and not deleted", { timeout: 120_000 }, async () => {
    let refused = 0;
    let startedAgain = 0;
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(Infinity, 0, 2), fc.array(step, { minLength: 20, maxLength: 80, size: "max" }), fc.boolean(), async (kept, all, hasUndo) => {
        const steps = all.filter((act) => hasUndo || act.do !== "undo");
        const note = new NoteForTests("Ada ẹ̀kọ́\n\nBọ́lá 😀 end");
        note.kept = kept;
        const errors: unknown[] = [];
        const editors = [0, 1, 2].map(() => editor(note, { onError: (error) => errors.push(error) }));
        let marks = 0;
        const typed: string[] = [];
        for (const act of steps) {
          if (act.do === "deliver") {
            const at = act.which % (note.waiting.length || 1);
            note.waiting.splice(at, 1)[0]?.();
          } else if (act.do === "outside") {
            note.outside({ ...range(note.body.toString(), act.at, act.cut), insert: act.text });
          } else if (act.do === "undo") {
            if (!isHidden(editors[act.who])) undo(editors[act.who].view);
          } else if (act.do === "swap") {
            swap(editors[act.who]);
          } else if (!isHidden(editors[act.who])) {
            const mark = String.fromCodePoint(0xe000 + marks++);
            typed.push(mark);
            const { from, to } = range(editors[act.who].text(), act.at, act.cut);
            editors[act.who].type(from, act.text + mark, to);
          }
          await Promise.resolve();
        }
        const undoes = steps.some((act) => act.do === "undo");
        const deletes = undoes || steps.some((act) => "cut" in act && act.cut > 0);
        await note.deliverAll();
        refused += note.refused;
        startedAgain += note.startedAgain;
        const text = note.body.toString();
        expect(errors).toEqual([]);
        expect(editors.map(({ doc }) => doc.body)).toEqual([text, text, text]);
        expect(editors.every(({ doc }) => doc.isSettled)).toBe(true);
        for (const mark of typed) {
          const times = text.split(mark).length - 1;
          // Two who delete one letter and both undo it have it twice.
          if (!undoes) expect(times).toBeLessThanOrEqual(1);
          if (!deletes) expect(times).toBe(1);
        }
        closeAll();
      }),
      { numRuns: RUNS, seed: SEED, endOnFailure: true },
    );
    // The runs reached what they are for.
    expect(refused).toBeGreaterThan(RUNS / 10);
    expect(startedAgain).toBeGreaterThan(RUNS / 20);
  });
});

const hidden = new WeakSet<SharedDocument>();
const isHidden = ({ doc }: ReturnType<typeof editor>): boolean => hidden.has(doc);

/** Takes the document off screen, or puts it back. */
function swap({ doc, view }: ReturnType<typeof editor>): void {
  if (hidden.delete(doc)) {
    view.setState(doc.stateFor(view, () => [history()]));
    doc.shownIn(view);
  } else {
    doc.hide(view);
    hidden.add(doc);
  }
}
