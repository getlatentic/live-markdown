/**
 * An incremental parse gives the tree a fresh parse gives. The definitions
 * the painter resolves links against are read off the incremental tree, so
 * a node the reuse invents is a link that the document does not define.
 */
import { markdownLanguage } from "@codemirror/lang-markdown";
import { TreeFragment, type Tree } from "@lezer/common";
import { expect, it } from "vitest";

const parser = markdownLanguage.parser;

function definitions(tree: Tree, doc: string): string[] {
  const found: string[] = [];
  tree.iterate({ enter: (node) => void (node.name === "LinkReference" && found.push(doc.slice(node.from, node.to))) });
  return found;
}

it("reads a line straight after a paragraph as part of it after two cut edits", () => {
  // `[x]: /x` straight under a paragraph line continues the paragraph: it is
  // no definition. The parse after the first edit stops short, as CodeMirror's
  // does when its time runs out; the second edit cuts the fragment that ends
  // at the first one, which must stay open at that end.
  const docA = "Filler paragraph number one.\n\n".repeat(20) + "Para P.\n\nNext.\n";
  let fragments = TreeFragment.addTree(parser.parse(docA));

  const at = docA.indexOf("Para P.\n") + "Para P.\n".length;
  const docB = `${docA.slice(0, at)}[x]: /x\n${docA.slice(at)}`;
  fragments = TreeFragment.applyChanges(fragments, [{ fromA: at, toA: at, fromB: at, toB: at + 8 }]);
  const partial = parser.startParse(docB, fragments);
  partial.stopAt(100);
  let cut: Tree | null = null;
  while (!cut) cut = partial.advance();
  fragments = TreeFragment.addTree(cut, fragments, true);

  const docC = docB.slice(0, 200) + docB.slice(500);
  fragments = TreeFragment.applyChanges(fragments, [{ fromA: 200, toA: 500, fromB: 200, toB: 200 }]);

  expect(definitions(parser.parse(docC), docC)).toEqual([]);
  expect(definitions(parser.parse(docC, fragments), docC)).toEqual([]);
});
