/** Counting between the characters of a string and the bytes they are in a
 *  file. */

/** How many bytes the character at `at` is, and how many units of the string. */
function sizeAt(text: string, at: number): { bytes: number; units: number } {
  const unit = text.charCodeAt(at);
  if (unit < 0x80) return { bytes: 1, units: 1 };
  if (unit < 0x800) return { bytes: 2, units: 1 };
  // The two halves of a character outside the basic plane: four bytes.
  if (unit >= 0xd800 && unit < 0xdc00 && at + 1 < text.length) return { bytes: 4, units: 2 };
  return { bytes: 3, units: 1 };
}

/** The number of bytes `text` is in a file. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let at = 0; at < text.length; ) {
    const size = sizeAt(text, at);
    bytes += size.bytes;
    at += size.units;
  }
  return bytes;
}

/** Where in `text` its byte `byte` is, which is the first of a character or
 *  the end. */
export function placeOfByte(text: string, byte: number): number {
  let bytes = 0;
  let at = 0;
  while (at < text.length && bytes < byte) {
    const size = sizeAt(text, at);
    bytes += size.bytes;
    at += size.units;
  }
  return at;
}
