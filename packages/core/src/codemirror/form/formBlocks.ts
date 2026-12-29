/** A closed ```form fence, drawn as a form to fill in. */

import { fenceBlocksField } from "../core/fenceBlocks";
import { FormWidget } from "./formWidget";
import { openedOrClosed, openIn } from "./openForm";

export const formBlocks = fenceBlocksField({
  isDrawn: (info) => /^form$/i.test(info.trim()),
  widget: (state, { from, to, source }, isSelected) => {
    const open = openIn(state);
    return new FormWidget({ source, isSelected, isOpen: open !== null && from <= open && open <= to, isReadOnly: state.readOnly }, from);
  },
  redrawn: (tr) => (tr.startState.readOnly === tr.state.readOnly ? openedOrClosed(tr).map((at) => ({ from: at, to: at })) : [{ from: 0, to: tr.state.doc.length }]),
});
