/** The text of a form as `model/FormText.lean` proves it right, whatever the
 *  form: what its reader reads, its writer writes, and a change makes of one. */

import { expect, it } from "vitest";

import changes from "../../../model/form-changes.tsv?raw";
import readings from "../../../model/form-readings.tsv?raw";
import writings from "../../../model/form-writings.tsv?raw";
import { removeQuestion, setQuestion } from "./formChanges";
import { type Question, type QuestionKind, readForm, writeQuestion } from "./formText";

const rowsOf = (table: string): string[][] => table.replace(/\n$/, "").split("\n").map((row) => row.split("\t"));
const SHOWN: Record<string, string> = { "\\": "\\\\", "\n": "\\n", "\t": "\\t" };
const shown = (text: string): string => text.replace(/[\\\n\t]/g, (sign) => SHOWN[sign]);
const textOf = (cell: string): string => cell.replace(/\\([\\nt])/g, (_, sign: string) => ({ n: "\n", t: "\t" })[sign] ?? sign);

function questionShown({ kind, label, answer, choices, limit }: Question): string {
  const more = kind === "choose one" ? `=${choices.map(shown).join("|")}` : limit ? `=${limit.most} ${limit.unit}` : "";
  return `${kind}${more};${shown(label)};${shown(answer)}`;
}

function questionOf(cell: string): Question {
  const [, kind, more, label, answer] = /^([a-z ]+)(?:=([^;]*))?;(.*?);(.*)$/.exec(cell) ?? [];
  const [most, unit] = (more ?? "").split(" ");
  return {
    kind: kind as QuestionKind,
    label: textOf(label),
    answer: textOf(answer),
    choices: kind === "choose one" && more ? more.split("|").map(textOf) : [],
    limit: kind !== "choose one" && more ? { most: Number(most), unit: unit as "words" | "characters" } : null,
  };
}

it("reads a form as the proved reader does", () => {
  const rows = rowsOf(readings);
  const wrong = rows.flatMap(([source, ...proof]) => {
    const read = readForm(textOf(source)).map(({ question }) => questionShown(question));
    return read.join("\t") === proof.join("\t") ? [] : [{ source, read, proof }];
  });
  expect(rows).toHaveLength(13_932);
  expect(wrong.slice(0, 20)).toEqual([]);
});

it("writes a question as the proved writer does", () => {
  const rows = rowsOf(writings);
  const wrong = rows.flatMap(([cell, proof]) => {
    const wrote = shown(writeQuestion(questionOf(cell)).join("\n"));
    return wrote === proof ? [] : [{ cell, wrote, proof }];
  });
  expect(rows).toHaveLength(1_170);
  expect(wrong.slice(0, 20)).toEqual([]);
});

it("changes a form as the proved definition does", () => {
  const rows = rowsOf(changes);
  const wrong = rows.flatMap(([source, at, to, proof]) => {
    const after = to === "" ? removeQuestion(textOf(source), Number(at)) : setQuestion(textOf(source), Number(at), questionOf(to));
    return shown(after) === proof ? [] : [{ source, at, to, after: shown(after), proof }];
  });
  expect(rows).toHaveLength(22_472);
  expect(wrong.slice(0, 20)).toEqual([]);
});
