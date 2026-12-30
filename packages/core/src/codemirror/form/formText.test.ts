import { describe, expect, it } from "vitest";

import { seeded } from "../core/randomEdits";
import { addQuestion, clearAnswers, removeQuestion, setChoices, setKind, setQuestion, swapWithNext } from "./formChanges";
import { asLabel, type Question, type QuestionKind, readForm, takesLines, writeQuestion } from "./formText";

const FORM = `Project name: Reading aloud: a study
What will you do? (long answer):
    We record twelve classes.

    Teachers told us why.
Kind of grant (one of Small, Medium, Large): Small
Pupils (number): 12
Start date (date): 2027-03-01
[x] I have read the rules
Signed by hand`;

const questions = (source: string): Question[] => readForm(source).map(({ question }) => question);
const written = (form: readonly Question[]): string => form.flatMap(writeQuestion).join("\n");

describe("a form's text", () => {
  it("is read as its questions and answers", () => {
    expect(questions(FORM).map(({ kind, label, answer }) => [kind, label, answer])).toEqual([
      ["short answer", "Project name", "Reading aloud: a study"],
      ["long answer", "What will you do?", "We record twelve classes.\n\nTeachers told us why."],
      ["choose one", "Kind of grant", "Small"],
      ["number", "Pupils", "12"],
      ["date", "Start date", "2027-03-01"],
      ["tick box", "I have read the rules", "yes"],
      ["text", "Signed by hand", ""],
    ]);
    expect(questions(FORM)[2].choices).toEqual(["Small", "Medium", "Large"]);
  });

  it("is written back as it was", () => expect(written(questions(FORM))).toBe(FORM));

  it("takes indented lines under any label as a long answer", () => {
    expect(questions("Why:\n  a\n\n  b\n\nWho: c").map(({ answer }) => answer)).toEqual(["a\n\nb", "c"]);
  });

  it("cannot be ended by an answer or a label", () => {
    const lines = written([
      { kind: "long answer", label: "``` a", answer: "```\n~~~", choices: [], limit: null },
      { kind: "tick box", label: "```", answer: "", choices: [], limit: null },
      { kind: "text", label: "~~~", answer: "", choices: [], limit: null },
    ]).split("\n");
    expect(lines.filter((line) => /^ {0,3}(?:`{3}|~{3})/.test(line))).toEqual([]);
  });

  it("reads back whatever was written", () => {
    const random = seeded(7);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)];
    const PIECES = ["a", "b", " ", ":", "\\", "(", ")", ",", "[", "]", "x", "```", "~~~", "(date)", "(one of a)", "[x] ", "(long answer)", "é", "\u2028", "\t", "#", "- "];
    const words = (extra: readonly string[] = []): string => Array.from({ length: Math.floor(random() * 6) }, () => pick([...PIECES, ...extra])).join("");
    const KINDS: readonly QuestionKind[] = ["short answer", "long answer", "choose one", "tick box", "number", "date", "text"];
    const ANSWERS: Record<QuestionKind, () => string> = {
      "short answer": words,
      "long answer": () => words(["\n", "\n\n", "\n"]),
      "choose one": () => words().trim(),
      "tick box": () => pick(["", "yes"]),
      number: words,
      date: words,
      text: () => "",
    };
    for (let round = 0; round < 20000; round++) {
      const form = Array.from({ length: 1 + Math.floor(random() * 3) }, (): Question => {
        const kind = pick(KINDS);
        const choices = kind === "choose one" ? [words(), words()].map((choice) => choice.trim()).filter((choice) => choice !== "") : [];
        const limit = takesLines(kind) && random() < 0.5 ? { most: 1 + Math.floor(random() * 999_999), unit: pick(["words", "characters"] as const) } : null;
        return { kind, label: asLabel(words()), answer: ANSWERS[kind](), choices, limit };
      });
      expect(questions(written(form)), JSON.stringify(form)).toEqual(form);
    }
  });
});

describe("a change to a form", () => {
  it("leaves the text of the other questions alone", () => {
    const byHand = "A:1\n\nB  (number):  2\nC:3";
    expect(setQuestion(byHand, 2, { answer: "4" })).toBe("A:1\n\nB  (number):  2\nC: 4");
    expect(swapWithNext(byHand, 0)).toBe("B  (number):  2\n\nA:1\nC:3");
    expect(removeQuestion(byHand, 1)).toBe("A:1\n\nC:3");
  });

  it("leaves a question that is indented one of its own", () => {
    const indented = "Age (number): 7\n  Why: a";
    expect(setKind(indented, 0, "short answer")).toBe("Age: 7\nWhy: a");
    expect(removeQuestion(`Name: b\n${indented}`, 1)).toBe("Name: b\nWhy: a");
    expect(swapWithNext(`Name: b\n${indented}`, 0)).toBe("Age (number): 7\nName: b\nWhy: a");
    expect(swapWithNext(`Name: b\n${indented}`, 1)).toBe("Name: b\nWhy: a\nAge (number): 7");
  });

  it("keeps a limit where the new kind can have one", () => {
    const limited = "Why? (long answer, max 200 words):";
    expect(setKind(limited, 0, "short answer")).toBe("Why? (short answer, max 200 words):");
    expect(setKind(limited, 0, "number")).toBe("Why? (number):");
    expect(setQuestion(limited, 0, { limit: null })).toBe("Why? (long answer):");
  });

  it("adds a question under the last one", () => {
    expect(addQuestion("")).toBe(":");
    expect(addQuestion("A: 1")).toBe("A: 1\n:");
    expect(addQuestion("A (long answer):\n    x\n\n")).toBe("A (long answer):\n    x\n:\n\n");
  });

  it("keeps an answer when the kind changes, where the new kind can hold it", () => {
    expect(setKind("A (long answer):\n    x\n    y", 0, "short answer")).toBe("A: x y");
    expect(setKind("A: x", 0, "long answer")).toBe("A (long answer):\n    x");
    expect(setKind("[x] A", 0, "short answer")).toBe("A:");
  });

  it("keeps the chosen one when the choices are put in another order", () => {
    expect(setChoices("A (one of S, M, L): S", 0, ["M", "S", "L"])).toBe("A (one of M, S, L): S");
  });

  it("follows the chosen one when it is renamed, and lets go when it is gone", () => {
    expect(setChoices("A (one of a, b): b", 0, ["a", "c"])).toBe("A (one of a, c): c");
    expect(setChoices("A (one of a, b): b", 0, ["a"])).toBe("A (one of a):");
    expect(setChoices("A (one of a, b): b", 0, ["b", "a", "c"])).toBe("A (one of b, a, c): b");
  });

  it("clears every answer and no question", () => {
    expect(clearAnswers(FORM)).toBe("Project name:\nWhat will you do? (long answer):\nKind of grant (one of Small, Medium, Large):\nPupils (number):\nStart date (date):\n[ ] I have read the rules\nSigned by hand");
  });
});
