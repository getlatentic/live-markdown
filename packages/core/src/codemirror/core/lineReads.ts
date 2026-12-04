/**
 * For tests that hold work per key constant: how many document lines a run
 * looks up. A scan of the text line by line shows here, where no tree walk
 * counter sees it.
 */
import { Text } from "@codemirror/state";

type LineLookup = (this: Text, at: number) => unknown;

/** Lines looked up by number or position while `run` runs. */
export function countLineReads(run: () => void): number {
  const proto = Text.prototype as unknown as Record<"line" | "lineAt", LineLookup>;
  const original = { line: proto.line, lineAt: proto.lineAt };
  let reads = 0;
  for (const name of ["line", "lineAt"] as const) {
    proto[name] = function (at) {
      reads++;
      return original[name].call(this, at);
    };
  }
  try {
    run();
  } finally {
    Object.assign(proto, original);
  }
  return reads;
}
