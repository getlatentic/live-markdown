/** A closed ```form fence, drawn as a form to fill in. */

import { fenceBlocksField } from "../core/fenceBlocks";
import { FormWidget } from "./formWidget";
import { openedOrClosed, openIn } from "./openForm";

export const formBlocks = fenceBlocksField({
  isDrawn: (info) => /^form$/i.test(info.trim()),
  widget: (state, { from, source }, isSelected) => new FormWidget({ source, isSelected, isOpen: openIn(state) === from }),
  redrawn: (tr) => openedOrClosed(tr).map((at) => ({ from: at, to: at })),
});
