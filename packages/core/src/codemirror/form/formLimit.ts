/** How much of its limit an answer takes. More than that is said, and never cut. */

import { element } from "./element";
import { type Limit, MOST } from "./formKind";

/** A letter and the tone marks on it are one character. */
const COUNTED: Readonly<Record<Limit["unit"], RegExp>> = { words: /\S+/g, characters: /\P{M}/gu };

export const countOf = (answer: string, unit: Limit["unit"]): number => answer.match(COUNTED[unit])?.length ?? 0;

const shown = (count: number): string => count.toLocaleString("en");

export function limitText({ most, unit }: Limit, answer: string): { readonly text: string; readonly isOver: boolean } {
  const count = countOf(answer, unit);
  const name = most === 1 ? unit.slice(0, -1) : unit;
  const over = count - most;
  return { text: `${shown(count)} / ${shown(most)} ${name}${over > 0 ? `, ${shown(over)} over` : ""}`, isOver: over > 0 };
}

/** The most that was typed, or null where it is no number. */
export function typedMost(typed: string): number | null {
  const most = Number(typed.replace(/[^0-9]/g, ""));
  return most > 0 ? Math.min(most, MOST) : null;
}

/** The count that stands under a field with a limit. */
export function limitCount(id: string): { readonly dom: HTMLElement; show(limit: Limit | null, answer: string): void } {
  const dom = element("p", { class: "cm-form__count", id });
  return {
    dom,
    show(limit, answer) {
      const { text, isOver } = limit ? limitText(limit, answer) : { text: "", isOver: false };
      dom.hidden = limit === null;
      dom.textContent = text;
      dom.classList.toggle("cm-form__count--over", isOver);
    },
  };
}
