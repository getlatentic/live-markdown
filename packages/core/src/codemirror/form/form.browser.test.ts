/** @browser: a form is filled in and changed with a real keyboard and pointer. */

import { undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { userEvent } from "@vitest/browser/context";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createMarkdownEditor, type MarkdownEditor } from "../../createMarkdownEditor";
import { formExtension } from "../extensions";
import { blockCommands } from "../format/blockCommands";
import { formatCommands } from "../format/formatCommands";

const FORM = "```form\nName: Ada\nWhy? (long answer):\nSize (one of S, M): S\nPupils (number):\nStart (date):\n[ ] Agreed\n```";
const NOTE = `Intro\n\n${FORM}\n\nEnd`;

let editor: MarkdownEditor;
let parent: HTMLElement;

function open(value: string): void {
  editor = createMarkdownEditor(parent, { value, onChange: () => {} });
  ensureSyntaxTree(editor.view.state, value.length, 5000);
  editor.view.dispatch({});
}

beforeEach(() => {
  parent = document.body.appendChild(document.createElement("div"));
});

afterEach(() => {
  editor.destroy();
  parent.remove();
});

const text = (): string => editor.view.state.doc.toString();
const form = (): HTMLElement => editor.view.dom.querySelector<HTMLElement>(".cm-form")!;
const field = (selector: string): HTMLInputElement => form().querySelector<HTMLInputElement>(selector)!;
const button = (name: string): HTMLElement => [...form().querySelectorAll("button")].find((each) => each.textContent === name || each.getAttribute("aria-label") === name)!;
const type = (keys: string): Promise<void> => userEvent.keyboard(keys);

const mac = /Mac/.test(navigator.platform);
const LINE_START = mac ? "{Meta>}{ArrowLeft}{/Meta}" : "{Home}";
const TEXT_START = mac ? "{Meta>}{ArrowUp}{/Meta}" : "{Control>}{Home}{/Control}";
const TEXT_END = mac ? "{Meta>}{ArrowDown}{/Meta}" : "{Control>}{End}{/Control}";
const UNDO = mac ? "{Meta>}z{/Meta}" : "{Control>}z{/Control}";
const REDO = mac ? "{Meta>}{Shift>}z{/Shift}{/Meta}" : "{Control>}{Shift>}z{/Shift}{/Control}";

describe("filling a form in", () => {
  beforeEach(() => open(NOTE));

  it("writes each answer in the note, going on with Tab", async () => {
    await userEvent.click(field("input"));
    await type("{End} L.{Tab}One{Enter}{Enter}Two{Tab}");
    expect((document.activeElement as HTMLInputElement).value).toBe("S");
    await type("{Tab}12{Tab}{Tab} ");
    expect(text()).toBe(NOTE.replace("Ada", "Ada L.").replace("(long answer):", "(long answer):\n    One\n\n    Two").replace("(number):", "(number): 12").replace("[ ]", "[x]"));
  });

  it("keeps the caret where it is typed in the middle of an answer", async () => {
    await userEvent.click(field("input"));
    await type(`${LINE_START}x y `);
    expect(text()).toContain("Name: x y Ada");
    expect(document.activeElement).toBe(field("input"));
  });

  it("chooses with a click, and takes a date", async () => {
    await userEvent.click(field("input[value=M], label:nth-of-type(2) input[type=radio]"));
    expect(text()).toContain("(one of S, M): M");
    await userEvent.fill(field("input[type=date]"), "2027-03-01");
    expect(text()).toContain("Start (date): 2027-03-01");
  });

  it("counts what is typed against the limit, and cuts nothing", async () => {
    editor.destroy();
    open("```form\nWhy? (long answer, max 3 words):\n```\n");
    const count = (): HTMLElement => form().querySelector<HTMLElement>(".cm-form__count")!;
    expect(count().textContent).toBe("0 / 3 words");
    await userEvent.click(field("textarea"));
    await type("one two three");
    expect(count().classList.contains("cm-form__count--over")).toBe(false);
    await type(" four");
    expect(count().textContent).toBe("4 / 3 words, 1 over");
    expect(count().classList.contains("cm-form__count--over")).toBe(true);
    expect(text()).toContain("    one two three four\n");
    expect(document.activeElement).toBe(field("textarea"));
  });

  it("sets a limit and takes it away", async () => {
    await userEvent.click(button("Edit questions"));
    await userEvent.selectOptions(field("[aria-label='Limit in']"), "characters");
    await userEvent.click(field("[aria-label=Limit]"));
    await type("50");
    expect(text()).toContain("Name (short answer, max 50 characters): Ada");
    await type("{Backspace}{Backspace}");
    expect(text()).toBe(NOTE);
  });

  it("says when a number is none, and keeps it", async () => {
    const pupils = field("input[inputmode]");
    await userEvent.click(pupils);
    await type("many");
    expect(text()).toContain("(number): many");
    expect(pupils.getAttribute("aria-invalid")).toBe("true");
  });

  it("takes typing back with undo, in the field", async () => {
    await userEvent.click(field("input"));
    await type(`{End}bc${UNDO}`);
    expect(text()).toBe(NOTE);
    expect(field("input").value).toBe("Ada");
    await type(REDO);
    expect(field("input").value).toBe("Adabc");
  });

  it("goes out of the form at its ends", async () => {
    await userEvent.click(field("input"));
    await type("{Shift>}{Tab}{/Shift}x");
    expect(text()).toBe(NOTE.replace("Intro\n", "Intro\nx"));
    await userEvent.click(button("Clear answers"));
    button("Edit questions").focus();
    await type("{Tab}y");
    expect(text().endsWith("```\ny\nEnd")).toBe(true);
  });

  it("clears the answers, and undo has them back", async () => {
    await userEvent.click(button("Clear answers"));
    expect(text()).toBe(NOTE.replace(" Ada", "").replace("): S", "):"));
    undo(editor.view);
    expect(text()).toBe(NOTE);
  });

  it("leaves the note alone when a style or a kind of line is asked for", async () => {
    await userEvent.click(field("input"));
    for (const run of [formatCommands.toggleBold, blockCommands.toggleHeading1, blockCommands.toggleBulletList]) run(editor.view);
    expect(text()).toBe(NOTE);
  });

  it("puts a block under the form it is asked for in", async () => {
    await userEvent.click(field("input"));
    blockCommands.insertDivider(editor.view);
    expect(text()).toBe(NOTE.replace("```\n\nEnd", "```\n\n---\n\nEnd"));
  });

  it("is as tall as what is typed in it", async () => {
    const long = form().querySelector("textarea")!;
    const before = long.offsetHeight;
    await userEvent.click(long);
    await type("a{Enter}b{Enter}c{Enter}d{Enter}e{Enter}f{Enter}g");
    expect(long.offsetHeight).toBeGreaterThan(before);
    expect(long.scrollHeight).toBeLessThanOrEqual(long.offsetHeight);
  });
});

describe("changing the questions", () => {
  it("puts a new form in, open at its first question", async () => {
    open("Intro");
    editor.view.dispatch({ selection: { anchor: 5 } });
    blockCommands.insertForm(editor.view);
    await type("Your name{Enter}Why?");
    expect(text()).toBe("Intro\n\n```form\nYour name:\nWhy?:\n```\n");
    await userEvent.selectOptions(form().querySelectorAll("select[aria-label='Kind of answer']")[1], "long answer");
    await userEvent.click(button("Done"));
    await type("Ada{Tab}So");
    expect(text()).toBe("Intro\n\n```form\nYour name: Ada\nWhy? (long answer):\n    So\n```\n");
  });

  it("types a question with spaces and a colon", async () => {
    open("");
    blockCommands.insertForm(editor.view);
    await type("Note: a b ");
    expect(form().querySelector("input")!.value).toBe("Note: a b ");
    expect(text()).toBe("```form\nNote\\: a b:\n```\n");
  });

  it("gives choices, moves and removes a question", async () => {
    open(NOTE);
    await userEvent.click(button("Edit questions"));
    const choices = [...form().querySelectorAll("textarea")].find(({ value }) => value === "S\nM")!;
    await userEvent.click(choices);
    await type(`${TEXT_END}{Enter}L`);
    expect(text()).toContain("Size (one of S, M, L): S");
    await userEvent.click(button("Move down"));
    expect(text()).toContain("form\nWhy? (long answer):\nName: Ada\n");
    await userEvent.click(button("Remove"));
    expect(text()).toContain("form\nName: Ada\n");
    expect(text()).not.toContain("Why?");
  });
});

describe("renaming the chosen one", () => {
  it("keeps it chosen, by way of an empty line", async () => {
    open(NOTE);
    await userEvent.click(button("Edit questions"));
    const choices = [...form().querySelectorAll("textarea")].find(({ value }) => value === "S\nM")!;
    await userEvent.click(choices);
    await type(`${TEXT_START}{Delete}Small`);
    expect(text()).toContain("Size (one of Small, M): Small");
  });
});

describe("a form in a list item or a quote", () => {
  const ITEM = "- a\n\n  ```form\n  Why? (long answer):\n      One\n  ```\n\n  - b";

  it("is drawn, and its text keeps the item's indent", async () => {
    open(ITEM);
    await userEvent.click(form().querySelector("textarea")!);
    await type(`${TEXT_END}{Enter}{Enter}Two`);
    expect(text()).toBe(ITEM.replace("One\n", "One\n\n      Two\n"));
  });

  it("is drawn in a quote, and its text keeps the quote's marks", async () => {
    open("> ```form\n> Why? (long answer):\n>     One\n> ```\n\nEnd");
    await userEvent.click(form().querySelector("textarea")!);
    await type(`${TEXT_END}{Enter}{Enter}> Two`);
    expect(text()).toBe("> ```form\n> Why? (long answer):\n>     One\n>\n>     > Two\n> ```\n\nEnd");
  });

  it("is not ended by backticks in an answer in a quote with no space", async () => {
    open(">```form\n>Why? (long answer):\n>```\n\nEnd");
    await userEvent.click(form().querySelector("textarea")!);
    await userEvent.fill(form().querySelector("textarea")!, "```\nmore");
    expect(form().querySelector("textarea")!.value).toBe("```\nmore");
    expect(text()).toBe(">```form\n>Why? (long answer):\n>     ```\n>     more\n>```\n\nEnd");
  });

  it("leaves the lines of the other questions as they were written", async () => {
    open(">```form\n> A: b\n> C: d\n>```\n\nEnd");
    await userEvent.fill(form().querySelector("input")!, "x");
    expect(text()).toBe(">```form\n>A: x\n> C: d\n>```\n\nEnd");
  });

  it("is put in, open at its first question", async () => {
    open("- a\n  - b");
    editor.view.dispatch({ selection: { anchor: 3 } });
    blockCommands.insertForm(editor.view);
    await type("Name");
    expect(text()).toBe("- a\n\n  ```form\n  Name:\n  ```\n\n  - b");
  });
});

describe("a form while the note changes around it", () => {
  const TWO = "```form\nA: 1\nB: 2\n```\n\nEnd";
  const answers = (): string[] => [...form().querySelectorAll("input")].map(({ value }) => value);
  const typeInB = async (): Promise<void> => {
    await userEvent.click(form().querySelectorAll("input")[1]);
    await type("{End}");
  };

  it("keeps a field with its question when one comes in above", async () => {
    open(TWO);
    await typeInB();
    editor.view.dispatch({ changes: { from: 8, insert: "New: n\n" } });
    expect(answers()).toEqual(["n", "1", "2"]);
    await type("!");
    expect(text()).toContain("New: n\nA: 1\nB: 2!");
  });

  it("keeps a field with its question when it moves", async () => {
    open(TWO);
    await typeInB();
    editor.view.dispatch({ changes: { from: 8, to: 17, insert: "B: 2\nA: 1" } });
    await type("!");
    expect(text()).toContain("B: 2!\nA: 1");
  });

  it("keeps the focus when another form is put in above, or taken out", async () => {
    open(TWO);
    await typeInB();
    editor.view.dispatch({ changes: { from: 0, insert: "```form\nX: 9\n```\n\n" } });
    await type("!");
    expect(text()).toContain("X: 9\n```\n\n```form\nA: 1\nB: 2!");
    editor.view.dispatch({ changes: { from: 0, to: 18 } });
    await type("?");
    expect(text()).toBe(TWO.replace("B: 2", "B: 2!?"));
  });

  it.each([
    ["another form above", "```form\nName: \nAge:\n```\n\n", "Ada"],
    ["code above, and another answer", "```\nx\n```\n\n", "Bob"],
  ])("keeps the focus when the whole text is set, with %s", async (_what, above, answer) => {
    open("Intro\n\n```form\nName: Ada\n```\n\nEnd");
    await userEvent.click(form().querySelector("input")!);
    await type("{End}");
    editor.setValue(`Intro\n\n${above}\`\`\`form\nName: ${answer}\n\`\`\`\n\nEnd`);
    await type("{End}ZZ");
    expect(text()).toBe(`Intro\n\n${above}\`\`\`form\nName: ${answer}ZZ\n\`\`\`\n\nEnd`);
  });

  it("keeps the focus when the whole text is set, changed above and below", async () => {
    const note = (n: number) => `top ${n}\n\n\`\`\`form\nA: \n\`\`\`\n\n\`\`\`form\nB: \n\`\`\`\n\nbottom ${n}`;
    open(note(1));
    await userEvent.click(document.querySelectorAll<HTMLInputElement>(".cm-form input")[1]);
    editor.setValue(note(2));
    await type("Z");
    expect(text()).toBe(note(2).replace("B: ", "B: Z"));
  });

  it("goes on in the note when an undo takes the form out", async () => {
    open("Intro\n");
    editor.view.dispatch({ selection: { anchor: 6 } });
    blockCommands.insertForm(editor.view);
    await type(UNDO);
    expect(text()).toBe("Intro\n");
    await type(REDO);
    expect(text()).toContain("```form");
  });

  it("can be filled in only while the note can be changed", () => {
    const parent = document.body.appendChild(document.createElement("div"));
    const lock = new Compartment();
    const view = new EditorView({ parent, state: EditorState.create({ doc: TWO, extensions: [lock.of([]), markdown({ base: markdownLanguage }), formExtension.extensions ?? []] }) });
    const isDisabled = () => view.dom.querySelector("input")!.disabled;
    expect(isDisabled()).toBe(false);
    view.dispatch({ effects: lock.reconfigure(EditorState.readOnly.of(true)) });
    expect(isDisabled()).toBe(true);
    view.dispatch({ effects: lock.reconfigure([]) });
    expect(isDisabled()).toBe(false);
    view.destroy();
    parent.remove();
  });

  it("does not part an emoji", async () => {
    open("```form\nMood: 😀\n```\n");
    const sent: string[] = [];
    const { view } = editor;
    const dispatch = view.dispatch.bind(view);
    view.dispatch = ((...specs: Parameters<typeof dispatch>) => {
      sent.push(JSON.stringify(view.state.update(...specs).changes));
      dispatch(...specs);
    }) as typeof view.dispatch;
    await userEvent.fill(form().querySelector("input")!, "😁");
    expect(text()).toContain("Mood: 😁");
    for (const change of sent) expect(change).not.toMatch(/\\ud[89a-f]/i);
  });
});

describe("a form as a block", () => {
  beforeEach(() => open(NOTE));

  it("is selected at its edge, entered with Enter, and deleted with Backspace", async () => {
    await userEvent.click(form().querySelector<HTMLElement>(".cm-form__card")!, { position: { x: 4, y: 4 } });
    expect(editor.view.state.selection.main.from).toBe(NOTE.indexOf("```form"));
    await type("{Enter}");
    expect(document.activeElement).toBe(field("input"));
    expect(text()).toBe(NOTE);
    await userEvent.click(form().querySelector<HTMLElement>(".cm-form__card")!, { position: { x: 4, y: 4 } });
    await type("{Backspace}");
    expect(text()).not.toContain("```");
  });

  it("is passed by the arrow keys, and never shows its text", async () => {
    editor.view.focus();
    editor.view.dispatch({ selection: { anchor: 5 } });
    for (let i = 0; i < 4; i++) {
      await type("{ArrowDown}");
      expect(form()).not.toBeNull();
    }
    await type("!");
    expect(text()).toContain("End!");
  });
});
