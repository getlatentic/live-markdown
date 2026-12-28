/** Calls back once nothing has happened for a while. */
export class Pause {
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly length: number) {}

  /** Something happened: the wait starts anew. */
  restart(onPause: () => void): void {
    this.stop();
    this.timer = setTimeout(onPause, this.length);
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}
