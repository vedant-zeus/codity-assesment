// Semaphore — limits concurrent job execution per queue per worker.
// Uses a simple counter + promise queue (no external deps).

export class Semaphore {
  private permits: number;
  private readonly queue: Array<() => void> = [];

  constructor(maxConcurrency: number) {
    this.permits = maxConcurrency;
  }

  async acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits--;
      return;
    }
    // No permits available — wait in queue
    await new Promise<void>((resolve) => this.queue.push(resolve));
  }

  release(): void {
    const next = this.queue.shift();
    if (next) {
      next(); // Give the permit directly to the next waiter
    } else {
      this.permits++;
    }
  }

  get available(): number { return this.permits; }
  get waiting(): number { return this.queue.length; }
}
