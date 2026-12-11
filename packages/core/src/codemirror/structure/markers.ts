/**
 * How list markers are spelled, for the places that read them from text
 * rather than from the syntax tree: text an edit may turn into an item,
 * and the number written in a marker.
 */

/** A list marker at the start of text, with the space, tab or line end
 *  that makes it one. */
export const MARKER_START = /^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;

/** A list marker and a task's box at the start of a line's text, with the
 *  spaces around them. */
const MARKER_AND_BOX = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?[ \t]*)?/;

/** An ordered marker: its number and its delimiter. */
export const ORDERED_MARKER = /^(\d{1,9})([.)])/;

/** Spaces after a marker before its text: past four, the text is code. */
export const MAX_PADDING = 4;

/** The most digits a marker's number has. */
export const MAX_DIGITS = 9;

/** The digits a marker starts with, or null for a bullet. */
export function digitsOf(marker: string): string | null {
  return ORDERED_MARKER.exec(marker)?.[1] ?? null;
}

/** The text past a marker and a task's box: what stays when a line turns
 *  into an item or out of one. */
export const pastMarker = (text: string): string => text.replace(MARKER_AND_BOX, "");
