/** The indent of a line that starts an item, a quote or a code block. */
const MARGIN = /^[ \t]*(?=(?:[-*+]|\d{1,9}[.)])[ \t]|>|`{3}|~{3})/;

/** A list, a quote or a code block copied from inside an item without the indent it had
 *  there, which makes code of it in a note of its own. The copy can go on into
 *  the lists around it: each run of lines loses the indent of its first item or block. */
export function withoutMargins(text: string): string {
  let margin: string | null = null;
  const lines = text.split("\n").map((line) => {
    if (margin === null && line.trim() === "") return line;
    if (margin === null || !line.startsWith(margin)) margin = MARGIN.exec(line)?.[0] ?? margin ?? "";
    return line.startsWith(margin) ? line.slice(margin.length) : line;
  });
  return lines.join("\n");
}
