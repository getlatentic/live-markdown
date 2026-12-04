// Every installed package must reach one copy of the highlighter: a second
// copy keeps its own rule table, the grammars' rules are invisible to it, and
// code blocks render uncoloured without any error.

import { fileURLToPath } from "node:url";

import { highlightCopies, problem } from "./highlightCopies.mjs";

const found = highlightCopies(fileURLToPath(new URL("..", import.meta.url)));
const failure = problem(found);
if (failure) {
  console.error(failure);
  process.exit(1);
}
const [[dir, { importers }]] = found.copies;
console.log(`${importers} importers share one @latentic/lezer-highlight: ${dir}`);
