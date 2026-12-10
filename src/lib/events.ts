import type { RoomPublicState } from "@/types/quiz";

type StateListener = (state: RoomPublicState) => void;

/**
 * Lightweight in-process Pub/Sub for VPS SSE mode (RUNTIME_MODE=vps).
 * On Vercel Serverless, clients use Edge-cached adaptive polling instead.
 */
class RoomEventBus {
  private listeners = new Map<string, Set<StateListener>>();

  subscribe(pin: string, listener: StateListener): () => void {
    let set = this.listeners.get(pin);
    if (!set) {
      set = new Set();
      this.listeners.set(pin, set);
    }
    set.add(listener);
    return () => {
      const current = this.listeners.get(pin);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(pin);
      }
    };
  }

  publish(pin: string, state: RoomPublicState): void {
    const set = this.listeners.get(pin);
    if (!set || set.size === 0) return;
    for (const listener of set) {
      try {
        listener(state);
      } catch {
        // Ignore broken SSE client streams
      }
    }
  }

  getSubscriberCount(pin: string): number {
    return this.listeners.get(pin)?.size ?? 0;
  }
}

const globalForEvents = globalThis as unknown as { __bpsQuizEventBus?: RoomEventBus };
export const roomEventBus = globalForEvents.__bpsQuizEventBus ?? new RoomEventBus();
if (!globalForEvents.__bpsQuizEventBus) {
  globalForEvents.__bpsQuizEventBus = roomEventBus;
}
