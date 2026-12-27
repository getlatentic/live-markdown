/** The indent of a line that starts an item, a quote or a code block. */
const MARGIN = /^[ \t]*(?=(?:[-*+]|\d{1,9}[.)])[ \t]|>|`{3}|~{3})/;

/** In text from elsewhere a `>` further in is more often the prompt of a
 *  command in indented code. */
const CODE_PROMPT = /^(?: {4}|\t)[ \t]*>/;

/** A list, a quote or a code block copied from inside an item without the indent it had
 *  there, which makes code of it in a note of its own. The copy can go on into
 *  the lists around it: each run of lines loses the indent of its first item or block. */
export function withoutMargins(text: string, isFromNote = false): string {
  let margin: string | null = null;
  const lines = text.split("\n").map((line) => {
    if (margin === null && line.trim() === "") return line;
    if (margin === null || !line.startsWith(margin)) margin = !isFromNote && CODE_PROMPT.test(line) ? "" : MARGIN.exec(line)?.[0] ?? margin ?? "";
    return line.startsWith(margin) ? line.slice(margin.length) : line;
  });
  return lines.join("\n");
}
