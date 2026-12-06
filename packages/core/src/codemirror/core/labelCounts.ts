/**
 * How many definitions each link label has, as an immutable map whose update
 * copies only the path to one label.
 *
 * A key typed in a definition's label moves a count from one label to
 * another. Copying a `Map` of every label for that costs time in step with
 * the number of labels: 32 ms a key in a note of 2 MB of link definitions.
 * Here the labels sit in a trie keyed by their hash, sixteen ways at each of
 * eight levels, and an update copies eight small arrays.
 */

const BITS = 4;
const WIDTH = 1 << BITS;
const LEVELS = 8;

/** Labels whose hashes match in all 32 bits share a leaf. */
type Leaf = readonly (readonly [label: string, count: number])[];
type Branch = readonly (Branch | Leaf | undefined)[];

/** FNV-1a, 32 bits. */
function hash(label: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const slot = (h: number, level: number): number => (h >>> (level * BITS)) & (WIDTH - 1);

function leafWith(leaf: Leaf | undefined, label: string, count: number): Leaf | undefined {
  const rest = (leaf ?? []).filter(([other]) => other !== label);
  if (count > 0) rest.push([label, count]);
  return rest.length ? rest : undefined;
}

/** `branch` with `label` counted `count` times (absent when 0). */
function branchWith(branch: Branch | undefined, h: number, level: number, label: string, count: number): Branch | undefined {
  const copy = branch ? branch.slice() : new Array<Branch | Leaf | undefined>(WIDTH).fill(undefined);
  const at = slot(h, level);
  copy[at] = level === LEVELS - 1 ? leafWith(copy[at] as Leaf | undefined, label, count) : branchWith(copy[at] as Branch | undefined, h, level + 1, label, count);
  return copy.some((child) => child !== undefined) ? copy : undefined;
}

function* labelsUnder(node: Branch | Leaf | undefined, level: number): Generator<string> {
  if (!node) return;
  if (level === LEVELS) {
    for (const [label] of node as Leaf) yield label;
    return;
  }
  for (const child of node as Branch) yield* labelsUnder(child, level + 1);
}

export class LabelCounts {
  private constructor(
    private readonly root: Branch | undefined,
    /** How many labels have a count. */
    readonly size: number,
  ) {}

  static readonly empty = new LabelCounts(undefined, 0);

  /** How many definitions `label` has. */
  count(label: string): number {
    const h = hash(label);
    let node: Branch | Leaf | undefined = this.root;
    for (let level = 0; level < LEVELS && node; level++) node = (node as Branch)[slot(h, level)];
    return (node as Leaf | undefined)?.find(([other]) => other === label)?.[1] ?? 0;
  }

  /** These counts with `label` counted `count` times: these same counts
   *  when that is what they hold already. */
  with(label: string, count: number): LabelCounts {
    const was = this.count(label);
    if (count === was) return this;
    const had = was > 0;
    const size = this.size + (count > 0 ? 1 : 0) - (had ? 1 : 0);
    return new LabelCounts(branchWith(this.root, hash(label), 0, label, count), size);
  }

  /** Every label with a count, in no set order. */
  labels(): IterableIterator<string> {
    return labelsUnder(this.root, 0);
  }
}

/**
 * The labels that have a count, read from `counts`. Membership is all it
 * answers, and membership is the same in every later `LabelCounts` until a
 * label gains its first definition or loses its last, so one view serves
 * until then.
 */
export class DefinedLabels implements ReadonlySet<string> {
  constructor(private readonly counts: LabelCounts) {}

  get size(): number {
    return this.counts.size;
  }

  has(label: string): boolean {
    return this.counts.count(label) > 0;
  }

  forEach(each: (value: string, key: string, set: ReadonlySet<string>) => void, thisArg?: unknown): void {
    for (const label of this.counts.labels()) each.call(thisArg, label, label, this);
  }

  *entries(): SetIterator<[string, string]> {
    for (const label of this.counts.labels()) yield [label, label];
  }

  keys(): SetIterator<string> {
    return this.counts.labels();
  }

  values(): SetIterator<string> {
    return this.counts.labels();
  }

  [Symbol.iterator](): SetIterator<string> {
    return this.counts.labels();
  }
}
