/**
 * What kind of answer a question takes, as it stands in brackets behind the
 * question:
 *
 *     kind = "number" | "date" | "one of" [ blank choice { "," choice } ]
 *          | ( "short answer" | "long answer" ) [ "," "max" count unit ]
 *     unit = "word" | "words" | "character" | "characters"
 */

import { escaped, isBlank, partsOf, type Sign, textOf, trimmed } from "./formSigns";

/** The most an answer should have. */
export interface Limit {
  readonly most: number;
  readonly unit: "words" | "characters";
}

export type FieldKind = "short answer" | "long answer" | "choose one" | "number" | "date";

export interface Kind {
  readonly kind: FieldKind;
  readonly choices: readonly string[];
  readonly limit: Limit | null;
}

export const MOST = 999_999;
const LIMIT = /^max ([1-9][0-9]{0,5}) (word|character)s?$/;
const CHOICES = "one of";

const kindOf = (kind: FieldKind, limit: Limit | null = null, choices: readonly string[] = []): Kind => ({ kind, choices, limit });

/** The letters of the Latin alphabet in lower case, and every other as it is. */
const lower = (text: string): string => text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

const readChoices = (signs: readonly Sign[]): string[] => partsOf(signs).map((part) => textOf(trimmed(part))).filter((choice) => choice !== "");

function readLimited(signs: readonly Sign[]): Kind | null {
  const [name, most, ...more] = partsOf(signs).map((part) => lower(textOf(trimmed(part))));
  if ((name !== "short answer" && name !== "long answer") || more.length > 0) return null;
  if (most === undefined) return kindOf(name);
  const limit = LIMIT.exec(most);
  return limit && kindOf(name, { most: Number(limit[1]), unit: limit[2] === "word" ? "words" : "characters" });
}

/** What the signs between the brackets name. */
export function readKind(signs: readonly Sign[]): Kind | null {
  const words = lower(textOf(signs));
  if (words === "number" || words === "date") return kindOf(words);
  const behind = signs[CHOICES.length];
  if (words.startsWith(CHOICES) && (!behind || isBlank(behind))) return kindOf("choose one", null, readChoices(signs.slice(CHOICES.length)));
  return readLimited(signs);
}

const writeLimit = (limit: Limit | null): string => (limit ? `, max ${limit.most} ${limit.most === 1 ? limit.unit.slice(0, -1) : limit.unit}` : "");

export function writeKind({ kind, choices, limit }: Kind): string {
  if (kind === "choose one") return CHOICES + choices.map((choice) => ` ${escaped(choice, "\\,():")}`).join(",");
  return kind === "short answer" || kind === "long answer" ? kind + writeLimit(limit) : kind;
}
