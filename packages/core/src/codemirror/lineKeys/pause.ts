/**
 * A pause for whatever waits on the event loop, at most every `ms`. Exploring
 * the line keys, and checking what was found, runs for minutes, and a test
 * worker that sends nothing for that long is taken for dead.
 */
export function pauses(ms: number): () => Promise<void> {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < ms) return;
    await new Promise((resume) => setTimeout(resume, 0));
    last = performance.now();
  };
}
