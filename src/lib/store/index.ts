import { MemoryStoreAdapter } from "@/lib/store/memory-adapter";
import { RedisStoreAdapter } from "@/lib/store/redis-adapter";
import type { QuizStoreAdapter } from "@/lib/store/types";

const globalForStore = globalThis as unknown as { __bpsQuizStore?: QuizStoreAdapter };

/**
 * Auto-detecting Dual-Adapter Store Factory:
 * 1. UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN -> Upstash HTTP Redis (Vercel Serverless)
 * 2. REDIS_URL -> TCP ioredis (VPS Multi-Instance / Docker)
 * 3. Fallback -> Built-in In-Memory Engine (Single-Node VPS / Local Dev, 0 external dependencies)
 */
export function getQuizStore(): QuizStoreAdapter {
  if (globalForStore.__bpsQuizStore) {
    return globalForStore.__bpsQuizStore;
  }

  let adapter: QuizStoreAdapter;
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    adapter = new RedisStoreAdapter("upstash-redis");
  } else if (process.env.REDIS_URL) {
    adapter = new RedisStoreAdapter("ioredis");
  } else {
    adapter = new MemoryStoreAdapter();
  }

  globalForStore.__bpsQuizStore = adapter;
  return adapter;
}

export function isVpsRealtimeMode(): boolean {
  return process.env.RUNTIME_MODE === "vps";
}
