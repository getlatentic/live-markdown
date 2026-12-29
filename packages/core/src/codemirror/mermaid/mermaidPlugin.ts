/** A closed ```mermaid fence, drawn as its diagram while the caret is outside it. */

import { type Fence, fenceBlocksField } from "../core/fenceBlocks";
import { isMermaidFenceInfo } from "./mermaidRender";
import { MermaidWidget } from "./mermaidWidget";

/** Where a diagram is, and its text. */
export type MermaidFence = Fence;

export const mermaidField = fenceBlocksField({
  isDrawn: isMermaidFenceInfo,
  widget: (_state, { source }, isSelected) => new MermaidWidget(source, isSelected),
});
