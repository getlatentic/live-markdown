/** The bold, links and code of one line of source, by where they stand in its
 *  text: two lines with the same ones are drawn alike. */

import type { EditorState } from "@codemirror/state";

import { treeAt } from "../core/treeAt";
import type { ModelLine } from "./model";

const BLOCKS = /^(?:Document|Blockquote|BulletList|OrderedList|ListItem|Task|Paragraph|(?:ATX|Setext)Heading\d|FencedCode|CodeBlock|CodeText|HTMLBlock|HorizontalRule|LinkReference|Table\w*|QuoteMark|ListMark|TaskMarker|HeaderMark)$/;

/** What of a paragraph's styles stands on the line `number`, `line` as read.
 *  A style that comes from the line above starts with `<`, and one that goes
 *  on ends with `>`. */
export function inlineOnLine(state: EditorState, number: number, line: ModelLine): string {
  if (line.leaf !== "Paragraph" && !line.leaf.includes("Heading")) return "";
  const { to } = state.doc.line(number);
  const from = to - line.text.trimStart().length;
  const found: string[] = [];
  treeAt(state, to).iterate({
    from,
    to,
    enter: (node) => {
      if (BLOCKS.test(node.name) || node.to <= from || node.from >= to) return;
      // Two spaces at the end of a line draw nothing.
      if (node.name === "HardBreak" && state.sliceDoc(node.from, node.to).trim() === "") return;
      found.push(`${node.name}${node.from < from ? "<" : node.from - from}-${node.to > to ? ">" : node.to - from}`);
    },
  });
  return found.join(",");
}
