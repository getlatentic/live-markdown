/** Where the most that an answer should have is set. */

import { element, showValue } from "./element";
import type { Limit } from "./formKind";
import { typedMost } from "./formLimit";

const UNITS: Readonly<Record<Limit["unit"], string>> = { words: "words", characters: "characters" };

export function limitField(changed: (limit: Limit | null) => void): { readonly dom: HTMLElement; show(limit: Limit | null): void } {
  const most = element("input", { type: "text", inputmode: "numeric", placeholder: "No limit", "aria-label": "Limit", autocomplete: "off" });
  const unit = element("select", { "aria-label": "Limit in" }, ...Object.entries(UNITS).map(([value, name]) => element("option", { value }, name)));
  const change = (): void => {
    const count = typedMost(most.value);
    changed(count === null ? null : { most: count, unit: unit.value as Limit["unit"] });
  };
  most.addEventListener("input", change);
  unit.addEventListener("change", change);
  return {
    dom: element("div", { class: "cm-form__limit" }, element("span", { "aria-hidden": "true" }, "At most"), most, unit),
    show(limit) {
      showValue(most, limit ? String(limit.most) : "", (typed) => String(typedMost(typed) ?? ""));
      // With no limit in the note, the unit that was chosen waits for a number.
      if (limit) unit.value = limit.unit;
    },
  };
}
