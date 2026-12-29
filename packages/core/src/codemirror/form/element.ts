/** An element with its attributes and children, for the page a form is drawn as. */
export function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, attributes: Readonly<Record<string, string>> = {}, ...children: readonly (Node | string)[]): HTMLElementTagNameMap[Tag] {
  const made = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  made.append(...children);
  return made;
}

/** An id no other element has, to tie a label to its field. */
let last = 0;
export const newId = (): string => `cm-form-${(last += 1)}`;

/** Shows `value` in a field, unless what is typed there is already that. The
 *  caret of a field that is written to jumps to its end. */
export function showValue(field: { value: string }, value: string, read: (typed: string) => string = (typed) => typed): void {
  if (read(field.value) !== value) field.value = value;
}
