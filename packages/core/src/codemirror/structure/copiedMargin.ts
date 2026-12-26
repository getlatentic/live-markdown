/** The indent of a line that starts an item. */
const MARGIN = /^[ \t]*(?=(?:[-*+]|\d{1,9}[.)])[ \t])/;

/** A list copied from inside another without the indent it had there, which
 *  makes code of it in a note of its own. The copy can go on into the lists
 *  around it: each run of lines loses the indent of its first item. */
export function withoutMargins(text: string): string {
  let margin: string | null = null;
  const lines = text.split("\n").map((line) => {
    if (margin === null && line.trim() === "") return line;
    if (margin === null || !line.startsWith(margin)) margin = MARGIN.exec(line)?.[0] ?? margin ?? "";
    return line.startsWith(margin) ? line.slice(margin.length) : line;
  });
  return lines.join("\n");
}
