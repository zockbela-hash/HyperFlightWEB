// Lightweight event bus / queue for future procedural Web Audio and network FX broadcast.
// Audio synthesis is intentionally deferred per user request; subscribers can attach here later.

export class SimEventBus {
  constructor() {
    this.queue = [];
    this.listeners = new Set();
  }

  emit(type, payload = null) {
    const evt = { type, payload };
    this.queue.push(evt);
    if (this.listeners.size > 0) {
      for (const fn of this.listeners) fn(evt);
    }
  }

  drain() {
    if (this.queue.length === 0) return [];
    const out = this.queue;
    this.queue = [];
    return out;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
