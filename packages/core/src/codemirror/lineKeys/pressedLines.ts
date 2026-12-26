/** The lines {@link explore} presses keys in, and what stands around them. */

/** What stands two lines up and beyond: the same window in different documents. */
export const SETTINGS = ["", "intro\n\n", "- zero\n", "- zero\n\n", "> said\n"];

export const ABOVE = [
  "",
  "\n",
  "some text\n",
  "# Title\n",
  "- one\n",
  "1. one\n",
  "- [ ] one\n",
  "- one\n  more\n",
  "> quoted\n",
  "```\ncode\n```\n",
  "- one\n  - two\n",
  "- one\n  - [ ] two\n",
  "  indented\n",
  "| A | B |\n| --- | --- |\n| 1 | 2 |\n",
  "| A | B |\n| --- | --- |\n| 1 | 2 |\n\n",
  "---\n",
  ">\n",
  "> - one\n",
  "> 1. one\n",
  "> - [ ] one\n",
  "- one\n   1. two\n",
  "> - one\n>   - two\n",
  "> 1. one\n>    1. two\n",
  "> - one\n>   - [ ] two\n",
  "> - one\n>   more\n",
  "> - one\n>\n",
];

/** Starts a further line of an item in a quote. In a quote with no item the
 *  spaces are part of the quote, and the line is not pressed in. */
export const QUOTED_ITEM_LINE = ">   ";
/** The kind a line must be read as to be pressed in, by its marker. */
export const ONLY_AS: Readonly<Record<string, string>> = { [QUOTED_ITEM_LINE]: "quotedContinuation" };

/** The caret's line, as `[marker, text]`. */
export const LINES: [string, string][] = [
  ["", ""],
  ["", "word text"],
  ["## ", "word text"],
  ["- ", "word text"],
  ["1. ", "word text"],
  ["- [ ] ", "word text"],
  ["  ", "word text"],
  ["> ", "word text"],
  [QUOTED_ITEM_LINE, "word text"],
  ["- ", ""],
  ["1. ", ""],
  ["- [ ] ", ""],
  ["> ", ""],
  ["## ", ""],
  ["  - ", "word text"],
  ["  - ", ""],
  ["  - [ ] ", "word text"],
  ["  - [ ] ", ""],
  ["", "---"],
  ["> - ", "word text"],
  ["> - ", ""],
  ["> 1. ", ""],
  ["> - [ ] ", ""],
  ["> 1. ", "word text"],
  ["> - [ ] ", "word text"],
  ["   1. ", "word text"],
  ["   1. ", ""],
  [">   - ", "word text"],
  [">   - ", ""],
  [">    1. ", "word text"],
  [">    1. ", ""],
  [">   - [ ] ", "word text"],
  [">   - [ ] ", ""],
];

export const BELOW = ["", "\nafter", "\n- after", "\n## After", "\n\nafter", "\n> after", "\n```\ncode\n```"];
