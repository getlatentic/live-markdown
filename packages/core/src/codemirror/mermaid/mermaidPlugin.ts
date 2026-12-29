/** A closed ```mermaid fence, drawn as its diagram while the caret is outside it. */

import { fenceBlocksField } from "../core/fenceBlocks";
import { isMermaidFenceInfo } from "./mermaidRender";
import { MermaidWidget } from "./mermaidWidget";

export const mermaidField = fenceBlocksField({
  isDrawn: isMermaidFenceInfo,
  widget: (_state, { source }, isSelected) => new MermaidWidget(source, isSelected),
});
