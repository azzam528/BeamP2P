/**
 * Abstraksi jam monotonic agar logika timer dan telemetry dapat diuji
 * secara deterministik pada unit test (PRD bagian 4 & 7.1).
 */
export interface MonotonicClock {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(handle: number): void;
  setInterval(callback: () => void, intervalMs: number): number;
  clearInterval(handle: number): void;
}

export const browserClock: MonotonicClock = {
  now: () => performance.now(),
  setTimeout: (cb, ms) => window.setTimeout(cb, ms),
  clearTimeout: (id) => window.clearTimeout(id),
  setInterval: (cb, ms) => window.setInterval(cb, ms),
  clearInterval: (id) => window.clearInterval(id),
};

/** Penampung timer yang dapat dibersihkan secara idempoten. */
export class TimerBag {
  private readonly timeouts = new Set<number>();
  private readonly intervals = new Set<number>();
  private readonly clock: MonotonicClock;

  constructor(clock: MonotonicClock = browserClock) {
    this.clock = clock;
  }

  after(delayMs: number, callback: () => void): void {
    const id = this.clock.setTimeout(() => {
      this.timeouts.delete(id);
      callback();
    }, delayMs);
    this.timeouts.add(id);
  }

  every(intervalMs: number, callback: () => void): void {
    const id = this.clock.setInterval(callback, intervalMs);
    this.intervals.add(id);
  }

  clearAll(): void {
    for (const id of this.timeouts) {
      this.clock.clearTimeout(id);
    }
    this.timeouts.clear();
    for (const id of this.intervals) {
      this.clock.clearInterval(id);
    }
    this.intervals.clear();
  }
}
