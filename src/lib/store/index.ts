import { MemoryStoreAdapter } from "@/lib/store/memory-adapter";
import { RedisStoreAdapter } from "@/lib/store/redis-adapter";
import { SqliteStoreAdapter } from "@/lib/store/sqlite-adapter";
import type { QuizStoreAdapter } from "@/lib/store/types";

const globalForStore = globalThis as unknown as { __bpsQuizStore?: QuizStoreAdapter };

/**
 * Auto-detecting 4-Tier Store Factory (Vercel & VPS Ready):
 * 1. UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN -> Upstash HTTP Redis (Vercel Serverless Production)
 * 2. REDIS_URL -> TCP ioredis (VPS Multi-Instance / High-Scale Cluster)
 * 3. SQLITE_PATH (or RUNTIME_MODE=vps without Redis) -> SQLite WAL Mode (VPS Persistent Single-File DB)
 * 4. Fallback -> Built-in In-Memory Engine (Zero-disk local dev / ephemeral)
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
  } else if (process.env.SQLITE_PATH || process.env.RUNTIME_MODE === "vps") {
    const dbPath = process.env.SQLITE_PATH || "./data/bps-quiz.sqlite";
    adapter = new SqliteStoreAdapter(dbPath);
  } else {
    adapter = new MemoryStoreAdapter();
  }

  globalForStore.__bpsQuizStore = adapter;
  return adapter;
}

export function isVpsRealtimeMode(): boolean {
  return process.env.RUNTIME_MODE === "vps";
}
