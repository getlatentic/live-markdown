import { mathPlugin } from "../math";
import { inlineScanRulesFacet } from "../core/inlineScan";
import { parseToEnd } from "../core/parseToEnd";
import { mathScanRule } from "../math/mathScanRule";
import { wholeFormulas } from "../math/wholeFormula";

import { type MarkdownExtension } from "./types";

export const mathExtension: MarkdownExtension = {
  name: "@compose/math",
  version: "0.1.0",
  description: "Renders `$x$` inline and `$$x$$` block math via KaTeX.",
  // Math is read as the parse reaches each line, so the module carries the
  // parse to the end itself; the editor surface adds the same extension.
  extensions: [parseToEnd, mathPlugin, wholeFormulas, inlineScanRulesFacet.of(mathScanRule)],
};
