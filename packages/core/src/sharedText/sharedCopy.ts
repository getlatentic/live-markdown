/**
 * What an editor needs of a text that several editors show. The host keeps the
 * one copy and gives each editor a {@link SharedCopy}. The copy has a version,
 * which goes up by one with each edit it takes.
 */

/** Names one editor to the shared copy. */
export type ViewId = number;

/** One edit the shared copy took. */
export interface SharedUpdate {
  /** The editor it was typed in. `null` when no editor has it already. */
  by: ViewId | null;
  /** A CodeMirror `ChangeSet` as JSON. */
  edits: unknown;
  /** The front matter from now on, when it changed. */
  head?: string;
}

/** All an editor needs to start. The body has "\n" for every line break, and
 *  no front matter: that is the head. */
export interface SharedSnapshot {
  version: number;
  head: string;
  body: string;
}

export type Pushed =
  /** Taken. The last edit made `version`, or an edit of the copy's own after it. */
  | { kind: "taken"; version: number }
  /** Not taken: these came first. */
  | { kind: "behind"; updates: SharedUpdate[] }
  /** Not taken, and what came first is gone. `taken` is how many edits this
   *  editor ever sent are in the snapshot. */
  | { kind: "tooFarBehind"; snapshot: SharedSnapshot; taken: number };

/** Edits every editor is told of. The first was made to version `from`. */
export interface SharedNews {
  from: number;
  updates: SharedUpdate[];
}

export interface SharedCopy {
  readonly view: ViewId;
  readonly start: SharedSnapshot;
  /** Edits typed here, each against the text the one before it made, and the
   *  first against `version`. The copy takes all of them, or none. */
  push(version: number, edits: unknown[]): Promise<Pushed>;
  /** What came after `version`. */
  since(version: number): Promise<Pushed>;
  /** Tells of edits as they are taken, in any order and more than once if it
   *  must. Returns what stops it. */
  listen(onNews: (news: SharedNews) => void): () => void;
}
