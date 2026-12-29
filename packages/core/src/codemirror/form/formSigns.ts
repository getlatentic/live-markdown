/** The signs of a form's line: its characters, each with whether a backslash
 *  in front takes its meaning away. `model/FormText.lean` proves them right. */

export interface Sign {
  readonly char: string;
  readonly isEscaped: boolean;
}

/** What a backslash can stand in front of. */
const PUNCTUATION = /[!-/:-@[-`{-~]/;

export function signsOf(line: string): Sign[] {
  const signs: Sign[] = [];
  for (let at = 0; at < line.length; at++) {
    const isEscaped = line[at] === "\\" && at + 1 < line.length && PUNCTUATION.test(line[at + 1]);
    if (isEscaped) at++;
    signs.push({ char: line[at], isEscaped });
  }
  return signs;
}

/** The signs as they are written. */
export const rawOf = (signs: readonly Sign[]): string => signs.map(({ char, isEscaped }) => (isEscaped ? `\\${char}` : char)).join("");

/** The text they stand for. */
export const textOf = (signs: readonly Sign[]): string => signs.map(({ char }) => char).join("");

/** `text` with a backslash in front of each of `signs`. */
export const escaped = (text: string, signs: string): string => [...text].map((char) => (signs.includes(char) ? `\\${char}` : char)).join("");

export const isPlain = (sign: Sign | undefined, char: string): boolean => sign?.char === char && !sign.isEscaped;

export const isBlank = (sign: Sign): boolean => sign.char.trim() === "";

/** The first plain `char`, or -1. */
export const indexOfPlain = (signs: readonly Sign[], char: string): number => signs.findIndex((sign) => isPlain(sign, char));

export function trimmed(signs: readonly Sign[]): readonly Sign[] {
  let start = 0;
  let end = signs.length;
  while (start < end && isBlank(signs[start])) start++;
  while (end > start && isBlank(signs[end - 1])) end--;
  return signs.slice(start, end);
}

/** `signs` between its plain commas. */
export function partsOf(signs: readonly Sign[]): readonly Sign[][] {
  const parts: Sign[][] = [[]];
  for (const sign of signs) {
    if (isPlain(sign, ",")) parts.push([]);
    else parts[parts.length - 1].push(sign);
  }
  return parts;
}
