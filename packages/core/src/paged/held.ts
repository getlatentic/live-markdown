/**
 * The windows a paged view holds: which bytes of the file its document
 * covers, and where a place in the document is in the file.
 */
import type { PagedWindow } from "./source";
import { placeOfByte, utf8Length } from "./utf8";

/** The document's text, read between two places. */
export interface DocumentText {
  sliceString(from: number, to: number): string;
}

/** One window as held: its bytes in the file, and its length in the document. */
interface Piece {
  from: number;
  to: number;
  chars: number;
}

/** The windows in file order, each directly after the one before. */
export class Held {
  private pieces: Piece[] = [];

  /** The bytes of the file the document covers. */
  get from(): number {
    return this.pieces[0]?.from ?? 0;
  }

  get to(): number {
    return this.pieces[this.pieces.length - 1]?.to ?? 0;
  }

  get count(): number {
    return this.pieces.length;
  }

  /** The length of the document. */
  get chars(): number {
    return this.pieces.reduce((sum, piece) => sum + piece.chars, 0);
  }

  only(window: PagedWindow): void {
    this.pieces = [pieceOf(window)];
  }

  /** Adds the window under the last one. Its bytes are counted from where
   *  the held text ends now: edits made since it was asked for have moved
   *  that place, and not the window's text. */
  addBelow(window: PagedWindow): void {
    const from = this.pieces.length === 0 ? window.from : this.to;
    this.pieces.push({ from, to: from + (window.to - window.from), chars: window.text.length });
  }

  addAbove(window: PagedWindow): void {
    this.pieces.unshift(pieceOf(window));
  }

  /** Drops windows from the top until no more than `most` bytes are held.
   *  At least `keep` characters below them stay. Returns the length of what
   *  was dropped in the document. */
  dropAbove(most: number, keep: number): number {
    return this.drop(most, keep, () => 0);
  }

  /** The same from the bottom, where `keep` characters above stay. */
  dropBelow(most: number, keep: number): number {
    return this.drop(most, keep, () => this.pieces.length - 1);
  }

  private drop(most: number, keep: number, farthest: () => number): number {
    const before = this.chars;
    let chars = before;
    while (this.pieces.length > 1 && this.to - this.from > most && chars - this.pieces[farthest()].chars >= keep) {
      chars -= this.pieces.splice(farthest(), 1)[0].chars;
    }
    return before - chars;
  }

  /**
   * The byte of the file at `pos` of the document. A window's text is not
   * read again to count its bytes: the place is taken as the same share of
   * the window's bytes as `pos` is of its characters. Exact at the edges of
   * a window, close inside it.
   */
  byteAt(pos: number): number {
    let start = 0;
    for (const piece of this.pieces) {
      if (pos <= start + piece.chars) {
        const share = piece.chars === 0 ? 0 : (pos - start) / piece.chars;
        return Math.round(piece.from + share * (piece.to - piece.from));
      }
      start += piece.chars;
    }
    return this.to;
  }

  /** The byte of the file at `pos` of the document, counted from its text,
   *  `doc`. */
  exactByteAt(pos: number, doc: DocumentText): number {
    const start = this.startAbove(pos);
    return start.byte + utf8Length(doc.sliceString(start.pos, pos));
  }

  /** The start of the window with `pos` in it: the nearest place above whose
   *  byte is known without counting. */
  startAbove(pos: number): { pos: number; byte: number } {
    let start = 0;
    for (const piece of this.pieces) {
      if (pos <= start + piece.chars) return { pos: start, byte: piece.from };
      start += piece.chars;
    }
    return { pos: start, byte: this.to };
  }

  /** The place in the document of the byte `byte` of the file, which it
   *  covers, counted from the text as `exactByteAt` does. */
  exactPosAt(byte: number, doc: DocumentText): number {
    let start = 0;
    for (const piece of this.pieces) {
      if (byte <= piece.to) return start + placeOfByte(doc.sliceString(start, start + piece.chars), byte - piece.from);
      start += piece.chars;
    }
    return start;
  }

  /**
   * The document's text from `edit.from` to `edit.to`, which is the file's
   * bytes `bytes.from` to `bytes.to`, was replaced by text of `edit.chars`
   * characters and `bytes.added` bytes. The window the edit starts in takes
   * the new text; the windows below move with it.
   */
  edited(edit: { from: number; to: number; chars: number }, bytes: { from: number; to: number; added: number }): void {
    let start = 0;
    let at = this.from;
    let placed = false;
    const pieces: Piece[] = [];
    for (const piece of this.pieces) {
      const end = start + piece.chars;
      let chars = piece.chars - overlap(edit.from, edit.to, start, end);
      let length = piece.to - piece.from - overlap(bytes.from, bytes.to, piece.from, piece.to);
      if (!placed && edit.from <= end) {
        placed = true;
        chars += edit.chars;
        length += bytes.added;
      }
      start = end;
      if (chars === 0 && length === 0) continue;
      pieces.push({ from: at, to: at + length, chars });
      at += length;
    }
    this.pieces = pieces.length > 0 ? pieces : [{ from: at, to: at, chars: 0 }];
  }

  /** The place in the document of the byte `byte` of the file, by the same
   *  share; clamped to the document. */
  posOf(byte: number): number {
    let start = 0;
    for (const piece of this.pieces) {
      if (byte < piece.to) {
        const share = piece.to === piece.from ? 0 : Math.max(0, byte - piece.from) / (piece.to - piece.from);
        return Math.round(start + share * piece.chars);
      }
      start += piece.chars;
    }
    return start;
  }
}

const pieceOf = ({ from, to, text }: PagedWindow): Piece => ({ from, to, chars: text.length });

/** How much of `[from, to)` is inside `[start, end)`. */
const overlap = (from: number, to: number, start: number, end: number): number => Math.max(0, Math.min(to, end) - Math.max(from, start));
