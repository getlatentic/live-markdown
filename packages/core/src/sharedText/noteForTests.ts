/**
 * Stands in for the host's one copy of a text, by the rules of Compose's
 * `live-note` crate. Every message waits until the test lets it through, so a
 * test can deliver them late, twice and in any order.
 */

import { ChangeSet, type ChangeSpec, Text } from "@codemirror/state";

import type { Pushed, SharedCopy, SharedNews, SharedSnapshot, SharedUpdate, ViewId } from "./sharedCopy";

export class NoteForTests {
  body: Text;
  head: string;
  version = 0;
  /** Messages on their way. */
  readonly waiting: (() => void)[] = [];
  /** How many of the last edits are kept for an editor that is behind. */
  kept = Infinity;
  /** How often a push was refused. */
  refused = 0;
  startedAgain = 0;

  private readonly updates: SharedUpdate[] = [];
  private readonly listeners = new Map<ViewId, (news: SharedNews) => void>();
  private readonly sent = new Map<ViewId, number>();
  private readonly asking = new Set<ViewId>();
  private views = 0;

  constructor(body: string, head = "") {
    this.body = Text.of(body.split("\n"));
    this.head = head;
  }

  attach(): SharedCopy {
    const view = ++this.views;
    this.sent.set(view, 0);
    return {
      view,
      start: this.snapshot(),
      push: (version, edits) => this.answer(view, () => this.push(view, version, edits)),
      since: (version) => this.answer(view, () => this.since(view, version)),
      listen: (onNews) => {
        this.listeners.set(view, onNews);
        return () => this.listeners.delete(view);
      },
    };
  }

  /** Another program's edit. */
  outside(changes: ChangeSpec): void {
    this.record([{ by: null, edits: ChangeSet.of(changes, this.body.length).toJSON() }]);
  }

  setHead(head: string): void {
    this.record([{ by: null, edits: ChangeSet.empty(this.body.length).toJSON(), head }]);
  }

  /** Lets every message through in turn, and those they lead to. */
  async deliverAll(): Promise<void> {
    for (let quiet = 0; quiet < 3; quiet++) {
      await new Promise((resume) => setTimeout(resume));
      while (this.waiting.length > 0) {
        quiet = 0;
        this.waiting.shift()!();
        await new Promise((resume) => setTimeout(resume));
      }
    }
  }

  private snapshot(): SharedSnapshot {
    return { version: this.version, head: this.head, body: this.body.toString() };
  }

  /** The question and its answer each take their time. */
  private answer(view: ViewId, ask: () => Pushed): Promise<Pushed> {
    if (this.asking.has(view)) return Promise.reject(new Error("It asked again before it had its answer"));
    this.asking.add(view);
    return new Promise((resolve, reject) => {
      this.waiting.push(() => {
        try {
          const found = ask();
          this.waiting.push(() => {
            this.asking.delete(view);
            resolve(found);
          });
        } catch (error) {
          this.asking.delete(view);
          reject(error as Error);
        }
      });
    });
  }

  private push(view: ViewId, version: number, edits: unknown[]): Pushed {
    if (version !== this.version) {
      this.refused++;
      return this.since(view, version);
    }
    this.sent.set(view, this.sent.get(view)! + edits.length);
    this.record(edits.map((edit) => ({ by: view, edits: edit })));
    return { kind: "taken", version: this.version };
  }

  private since(view: ViewId, version: number): Pushed {
    const behind = this.version - version;
    if (behind <= this.kept) return { kind: "behind", updates: this.updates.slice(version) };
    this.startedAgain++;
    return { kind: "tooFarBehind", snapshot: this.snapshot(), taken: this.sent.get(view)! };
  }

  private record(updates: SharedUpdate[]): void {
    const from = this.version;
    for (const update of updates) {
      this.body = ChangeSet.fromJSON(update.edits).apply(this.body);
      this.head = update.head ?? this.head;
      this.updates.push(update);
      this.version++;
    }
    for (const tell of this.listeners.values()) this.waiting.push(() => tell({ from, updates }));
  }
}
