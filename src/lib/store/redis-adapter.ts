import { Redis as UpstashRedis } from "@upstash/redis";
import IORedis from "ioredis";
import { evaluateAnswer } from "@/lib/scoring";
import { roomEventBus } from "@/lib/events";
import {
  FINAL_LEADERBOARD_PAUSE_MS,
  LATE_GRACE_PERIOD_MS,
  PODIUM_COUNTDOWN_MS,
  ROOM_TTL_SECONDS,
  START_SYNC_BUFFER_MS,
  advanceTimedMetaIfExpired,
  toPublicQuestion,
  type CreateRoomResult,
  type HostActionInput,
  type JoinPlayerInput,
  type JoinPlayerResult,
  type QuizStoreAdapter,
  type SubmitAnswerInput,
  type SubmitAnswerResult,
} from "@/lib/store/types";
import type {
  ActiveRoomSummary,
  AdminUserPublic,
  AdminUserRecord,
  AnswerRecord,
  LeaderboardEntry,
  PlayerPersonalState,
  PlayerRecord,
  Question,
  QuestionAnalytics,
  QuizPackage,
  RoomExportData,
  RoomMeta,
  RoomPublicState,
} from "@/types/quiz";
import {
  createInitialWheelLiveState,
  toWheelTemplateSummary,
  type WheelLiveState,
  type WheelTemplate,
  type WheelTemplateSummary,
} from "@/lib/wheel";

/**
 * Minimal unified Redis driver so BOTH Upstash HTTP Redis (Vercel Serverless)
 * and TCP ioredis (VPS) share 100% identical atomic logic.
 */
interface RedisDriver {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  hget(key: string, field: string): Promise<string | null>;
  hset(key: string, field: string, value: string): Promise<void>;
  hdel(key: string, field: string): Promise<number>;
  hsetnx(key: string, field: string, value: string): Promise<number>;
  hgetall(key: string): Promise<Record<string, string>>;
  hlen(key: string): Promise<number>;
  hincrby(key: string, field: string, increment: number): Promise<number>;
  sadd(key: string, members: string[]): Promise<void>;
  smembers(key: string): Promise<string[]>;
  srem(key: string, member: string): Promise<void>;
  sismember(key: string, member: string): Promise<boolean>;
  zadd(key: string, score: number, member: string): Promise<void>;
  zincrby(key: string, increment: number, member: string): Promise<void>;
  zrevrangeWithScores(key: string, start: number, stop: number): Promise<Array<{ member: string; score: number }>>;
  zrevrank(key: string, member: string): Promise<number | null>;
  zcard(key: string): Promise<number>;
  zrem(key: string, member: string): Promise<void>;
  expire(key: string, ttlSeconds: number): Promise<void>;
}

function createUpstashDriver(): RedisDriver {
  const client = new UpstashRedis({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  });

  const toStr = (v: unknown): string | null => {
    if (v === null || v === undefined) return null;
    return typeof v === "string" ? v : JSON.stringify(v);
  };

  return {
    async get(key) {
      return toStr(await client.get(key));
    },
    async set(key, value, ttlSeconds) {
      await client.set(key, value, { ex: ttlSeconds });
    },
    async del(key) {
      await client.del(key);
    },
    async hget(key, field) {
      return toStr(await client.hget(key, field));
    },
    async hset(key, field, value) {
      await client.hset(key, { [field]: value });
    },
    async hdel(key, field) {
      return await client.hdel(key, field);
    },
    async hsetnx(key, field, value) {
      return await client.hsetnx(key, field, value);
    },
    async hgetall(key) {
      const res = await client.hgetall<Record<string, unknown>>(key);
      if (!res) return {};
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(res)) {
        out[k] = typeof v === "string" ? v : JSON.stringify(v);
      }
      return out;
    },
    async hlen(key) {
      return await client.hlen(key);
    },
    async hincrby(key, field, increment) {
      return await client.hincrby(key, field, increment);
    },
    async sadd(key, members) {
      if (members.length === 0) return;
      // Chunk large whitelists to stay within Upstash payload limits
      const chunkSize = 500;
      for (let i = 0; i < members.length; i += chunkSize) {
        const chunk = members.slice(i, i + chunkSize) as [string, ...string[]];
        await client.sadd(key, ...chunk);
      }
    },
    async smembers(key) {
      const res = await client.smembers(key);
      return Array.isArray(res) ? res.map(String) : [];
    },
    async srem(key, member) {
      await client.srem(key, member);
    },
    async sismember(key, member) {
      return (await client.sismember(key, member)) === 1;
    },
    async zadd(key, score, member) {
      await client.zadd(key, { score, member });
    },
    async zincrby(key, increment, member) {
      await client.zincrby(key, increment, member);
    },
    async zrevrangeWithScores(key, start, stop) {
      const raw = await client.zrange(key, start, stop, { rev: true, withScores: true });
      const result: Array<{ member: string; score: number }> = [];
      for (let i = 0; i < raw.length; i += 2) {
        result.push({ member: String(raw[i]), score: Number(raw[i + 1]) });
      }
      return result;
    },
    async zrevrank(key, member) {
      const r = await client.zrevrank(key, member);
      return r === null ? null : Number(r);
    },
    async zcard(key) {
      return await client.zcard(key);
    },
    async zrem(key, member) {
      await client.zrem(key, member);
    },
    async expire(key, ttlSeconds) {
      await client.expire(key, ttlSeconds);
    },
  };
}

function createIORedisDriver(): RedisDriver {
  const client = new IORedis(process.env.REDIS_URL!, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: false,
  });

  return {
    async get(key) {
      return await client.get(key);
    },
    async set(key, value, ttlSeconds) {
      await client.set(key, value, "EX", ttlSeconds);
    },
    async del(key) {
      await client.del(key);
    },
    async hget(key, field) {
      return await client.hget(key, field);
    },
    async hset(key, field, value) {
      await client.hset(key, field, value);
    },
    async hdel(key, field) {
      return await client.hdel(key, field);
    },
    async hsetnx(key, field, value) {
      return await client.hsetnx(key, field, value);
    },
    async hgetall(key) {
      return await client.hgetall(key);
    },
    async hlen(key) {
      return await client.hlen(key);
    },
    async hincrby(key, field, increment) {
      return await client.hincrby(key, field, increment);
    },
    async sadd(key, members) {
      if (members.length === 0) return;
      await client.sadd(key, ...members);
    },
    async smembers(key) {
      return await client.smembers(key);
    },
    async srem(key, member) {
      await client.srem(key, member);
    },
    async sismember(key, member) {
      return (await client.sismember(key, member)) === 1;
    },
    async zadd(key, score, member) {
      await client.zadd(key, score, member);
    },
    async zincrby(key, increment, member) {
      await client.zincrby(key, increment, member);
    },
    async zrevrangeWithScores(key, start, stop) {
      const raw = await client.zrevrange(key, start, stop, "WITHSCORES");
      const result: Array<{ member: string; score: number }> = [];
      for (let i = 0; i < raw.length; i += 2) {
        result.push({ member: raw[i], score: Number(raw[i + 1]) });
      }
      return result;
    },
    async zrevrank(key, member) {
      const r = await client.zrevrank(key, member);
      return r === null ? null : Number(r);
    },
    async zcard(key) {
      return await client.zcard(key);
    },
    async zrem(key, member) {
      await client.zrem(key, member);
    },
    async expire(key, ttlSeconds) {
      await client.expire(key, ttlSeconds);
    },
  };
}

const kActivePins = "bpsquiz:active_pins";
const kAdminUsers = "bpsquiz:admin_users";
const kMeta = (pin: string) => `bpsquiz:${pin}:meta`;
const kQuestions = (pin: string) => `bpsquiz:${pin}:questions`;
const kWhitelist = (pin: string) => `bpsquiz:${pin}:whitelist`;
const kPlayers = (pin: string) => `bpsquiz:${pin}:players`;
const kIdMap = (pin: string) => `bpsquiz:${pin}:idmap`;
const kScores = (pin: string) => `bpsquiz:${pin}:scores`;
const kAns = (pin: string, qIdx: number) => `bpsquiz:${pin}:ans:${qIdx}`;
const kDist = (pin: string, qIdx: number) => `bpsquiz:${pin}:dist:${qIdx}`;

export class RedisStoreAdapter implements QuizStoreAdapter {
  readonly adapterName: "upstash-redis" | "ioredis";
  private redis: RedisDriver;

  constructor(mode: "upstash-redis" | "ioredis") {
    this.adapterName = mode;
    this.redis = mode === "upstash-redis" ? createUpstashDriver() : createIORedisDriver();
  }

  private async readMeta(pin: string): Promise<RoomMeta | null> {
    const raw = await this.redis.get(kMeta(pin));
    return raw ? (JSON.parse(raw) as RoomMeta) : null;
  }

  private async readQuestions(pin: string): Promise<Question[]> {
    const raw = await this.redis.get(kQuestions(pin));
    return raw ? (JSON.parse(raw) as Question[]) : [];
  }

  async createRoom(
    pin: string,
    quiz: QuizPackage,
    hostTokenHash: string,
    accessCode: string,
    accessGrantKey: string
  ): Promise<CreateRoomResult> {
    const now = Date.now();
    const meta: RoomMeta = {
      pin,
      title: quiz.title,
      subtitle: quiz.subtitle,
      organization: quiz.organization,
      logoDataUrl: quiz.logoDataUrl,
      mode: quiz.settings.mode,
      theme: quiz.settings.theme,
      accessPolicy: quiz.settings.accessPolicy,
      requireUnit: quiz.settings.requireUnit,
      shuffleQuestions: quiz.settings.shuffleQuestions,
      shuffleOptions: quiz.settings.shuffleOptions,
      showScoreImmediately: quiz.settings.showScoreImmediately,
      sessionDurationMin: quiz.settings.sessionDurationMin ?? 10,
      selfPacedTotalTimeSec: quiz.settings.selfPacedTotalTimeSec,
      locked: false,
      phase: "LOBBY",
      version: 1,
      currentQuestionIndex: -1,
      totalQuestions: quiz.questions.length,
      phaseStartedAt: now,
      phaseEndsAt: 0,
      createdAt: now,
      hostTokenHash,
      accessCode,
      accessGrantKey,
    };

    await this.redis.set(kMeta(pin), JSON.stringify(meta), ROOM_TTL_SECONDS);
    await this.redis.set(kQuestions(pin), JSON.stringify(quiz.questions), ROOM_TTL_SECONDS);
    await this.redis.sadd(kActivePins, [pin]);
    await this.redis.expire(kActivePins, ROOM_TTL_SECONDS);

    const normalizedWhitelist = (quiz.settings.whitelist ?? [])
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
    if (normalizedWhitelist.length > 0) {
      await this.redis.sadd(kWhitelist(pin), normalizedWhitelist);
      await this.redis.expire(kWhitelist(pin), ROOM_TTL_SECONDS);
    }

    return { meta };
  }

  async getRoomMeta(pin: string): Promise<RoomMeta | null> {
    return this.readMeta(pin);
  }

  async getPublicState(pin: string): Promise<RoomPublicState | null> {
    const meta = await this.readMeta(pin);
    if (!meta) return null;

    if (advanceTimedMetaIfExpired(meta, Date.now())) {
      await this.redis.set(kMeta(pin), JSON.stringify(meta), ROOM_TTL_SECONDS);
    }

    const [playerCount, answeredCount] = await Promise.all([
      this.redis.zcard(kScores(pin)),
      meta.currentQuestionIndex >= 0 ? this.redis.hlen(kAns(pin, meta.currentQuestionIndex)) : Promise.resolve(0),
    ]);

    const state: RoomPublicState = {
      pin: meta.pin,
      accessCode: meta.accessCode,
      title: meta.title,
      subtitle: meta.subtitle,
      organization: meta.organization,
      logoDataUrl: meta.logoDataUrl,
      mode: meta.mode,
      theme: meta.theme,
      accessPolicy: meta.accessPolicy,
      requireUnit: meta.requireUnit,
      locked: meta.locked,
      phase: meta.phase,
      version: meta.version,
      currentQuestionIndex: meta.currentQuestionIndex,
      totalQuestions: meta.totalQuestions,
      phaseStartedAt: meta.phaseStartedAt,
      phaseEndsAt: meta.phaseEndsAt,
      serverTime: Date.now(),
      playerCount,
      answeredCount,
      showScoreImmediately: meta.showScoreImmediately,
      sessionDurationMin: meta.sessionDurationMin ?? 10,
      selfPacedTotalTimeSec: meta.selfPacedTotalTimeSec,
      shuffleQuestions: meta.shuffleQuestions,
      shuffleOptions: meta.shuffleOptions,
    };

    if (meta.phase === "LOBBY") {
      const topIds = await this.redis.zrevrangeWithScores(kScores(pin), 0, 39);
      const playersRaw = await Promise.all(topIds.map((item) => this.redis.hget(kPlayers(pin), item.member)));
      state.recentPlayers = playersRaw
        .map((r) => (r ? (JSON.parse(r) as PlayerRecord) : null))
        .filter((p): p is PlayerRecord => Boolean(p && !p.kicked))
        .map((p) => ({ id: p.id, name: p.name, unit: p.unit }));
    }

    if (meta.mode === "LIVE" && meta.currentQuestionIndex >= 0) {
      const questions = await this.readQuestions(pin);
      const q = questions[meta.currentQuestionIndex];
      if (q && (meta.phase === "QUESTION" || meta.phase === "REVEAL" || meta.phase === "COUNTDOWN")) {
        state.currentQuestion = toPublicQuestion(q, meta.currentQuestionIndex);
      }
      if (q && meta.phase === "REVEAL") {
        const [distRaw, ansAll] = await Promise.all([
          this.redis.hgetall(kDist(pin, meta.currentQuestionIndex)),
          this.redis.hgetall(kAns(pin, meta.currentQuestionIndex)),
        ]);
        const distribution: Record<string, number> = {};
        for (const [k, v] of Object.entries(distRaw)) {
          distribution[k] = Number(v) || 0;
        }
        let correctCount = 0;
        for (const raw of Object.values(ansAll)) {
          const parsed = JSON.parse(raw) as AnswerRecord;
          if (parsed.isCorrect) correctCount++;
        }
        state.reveal = {
          questionIndex: meta.currentQuestionIndex,
          correctOptionIds: q.correctOptionIds,
          acceptedTexts: q.acceptedTexts,
          explanation: q.explanation,
          distribution,
          totalAnswered: Object.keys(ansAll).length,
          correctCount,
        };
      }
    }

    if (meta.mode === "SELF_PACED" && (meta.phase === "QUESTION" || meta.phase === "PODIUM")) {
      const questions = await this.readQuestions(pin);
      state.selfPacedQuestions = questions.map((q, idx) => toPublicQuestion(q, idx));
    }

    if (
      meta.phase === "LEADERBOARD" ||
      meta.phase === "COUNTDOWN" ||
      meta.phase === "PODIUM" ||
      (meta.mode === "SELF_PACED" && meta.phase === "QUESTION")
    ) {
      state.leaderboard = await this.getLeaderboard(pin, 10);
    }

    return state;
  }

  async joinPlayer(input: JoinPlayerInput): Promise<JoinPlayerResult> {
    const meta = await this.readMeta(input.pin);
    if (!meta) {
      return { ok: false, status: 404, error: "Room dengan PIN tersebut tidak ditemukan atau sudah berakhir." };
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedId = input.identifier?.trim().toLowerCase() || "";
    if (meta.accessPolicy === "WHITELIST") {
      const [emailAllowed, idAllowed] = await Promise.all([
        this.redis.sismember(kWhitelist(input.pin), normalizedEmail),
        normalizedId ? this.redis.sismember(kWhitelist(input.pin), normalizedId) : Promise.resolve(false),
      ]);
      if (!emailAllowed && !idAllowed) {
        return {
          ok: false,
          status: 403,
          error: "Email atau NIP Anda tidak terdaftar dalam daftar peserta (Whitelist) sesi ini.",
        };
      }
    }

    const existingPlayerId =
      (await this.redis.hget(kIdMap(input.pin), normalizedEmail)) ||
      (normalizedId ? await this.redis.hget(kIdMap(input.pin), normalizedId) : null);

    if (existingPlayerId) {
      const rawExisting = await this.redis.hget(kPlayers(input.pin), existingPlayerId);
      if (rawExisting) {
        const existing = JSON.parse(rawExisting) as PlayerRecord;
        if (existing.kicked) {
          return { ok: false, status: 403, error: "Akses Anda telah dicabut oleh Host." };
        }
        return { ok: true, player: existing, reconnected: true };
      }
    }

    if (meta.locked) {
      return { ok: false, status: 403, error: "Room sedang dikunci oleh Host." };
    }

    const player: PlayerRecord = {
      id: input.playerId,
      name: input.name,
      email: normalizedEmail,
      unit: input.unit?.trim() || undefined,
      identifier: input.identifier?.trim() || undefined,
      score: 0,
      correctCount: 0,
      answeredCount: 0,
      streak: 0,
      totalResponseMs: 0,
      tabSwitches: 0,
      joinedAt: Date.now(),
    };

    await Promise.all([
      this.redis.hset(kPlayers(input.pin), player.id, JSON.stringify(player)),
      this.redis.zadd(kScores(input.pin), 0, player.id),
      this.redis.hset(kIdMap(input.pin), normalizedEmail, player.id),
      normalizedId ? this.redis.hset(kIdMap(input.pin), normalizedId, player.id) : Promise.resolve(),
    ]);

    await Promise.all([
      this.redis.expire(kPlayers(input.pin), ROOM_TTL_SECONDS),
      this.redis.expire(kScores(input.pin), ROOM_TTL_SECONDS),
      this.redis.expire(kIdMap(input.pin), ROOM_TTL_SECONDS),
    ]);

    return { ok: true, player, reconnected: false };
  }

  async submitAnswer(input: SubmitAnswerInput): Promise<SubmitAnswerResult> {
    const meta = await this.readMeta(input.pin);
    if (!meta) return { ok: false, status: 404, error: "Room tidak ditemukan." };

    const rawPlayer = await this.redis.hget(kPlayers(input.pin), input.playerId);
    if (!rawPlayer) return { ok: false, status: 403, error: "Peserta tidak terdaftar." };
    const player = JSON.parse(rawPlayer) as PlayerRecord;
    if (player.kicked) return { ok: false, status: 403, error: "Akses peserta telah dicabut." };

    const questions = await this.readQuestions(input.pin);
    const q = questions[input.questionIndex];
    if (!q) return { ok: false, status: 400, error: "Nomor soal tidak valid." };

    const now = Date.now();
    if (advanceTimedMetaIfExpired(meta, now)) {
      await this.redis.set(kMeta(input.pin), JSON.stringify(meta), ROOM_TTL_SECONDS);
    }
    let responseMs = 0;

    if (meta.mode === "LIVE") {
      if (meta.phase !== "QUESTION" || meta.currentQuestionIndex !== input.questionIndex) {
        return { ok: false, status: 409, error: "Waktu menjawab untuk soal ini sudah ditutup." };
      }
      if (meta.phaseEndsAt > 0 && now > meta.phaseEndsAt + LATE_GRACE_PERIOD_MS) {
        return { ok: false, status: 409, error: "Waktu habis." };
      }
      responseMs = Math.max(0, now - meta.phaseStartedAt);
    } else {
      if (meta.phase !== "QUESTION") {
        return { ok: false, status: 409, error: "Sesi kuis mandiri belum dimulai atau sudah ditutup." };
      }
      if (meta.phaseEndsAt > 0 && now > meta.phaseEndsAt + LATE_GRACE_PERIOD_MS) {
        return { ok: false, status: 409, error: "Batas waktu sesi telah berakhir." };
      }
      const rawElapsed =
        typeof input.clientElapsedMs === "number" ? input.clientElapsedMs : Math.max(500, now - player.joinedAt);
      responseMs = Math.min(q.timeLimitSec * 1000, Math.max(500, rawElapsed));
    }

    const evalResult = evaluateAnswer({
      question: q,
      selectedOptionIds: input.selectedOptionIds,
      textAnswer: input.textAnswer,
      responseMs,
      currentStreak: player.streak,
    });

    const record: AnswerRecord = {
      playerId: player.id,
      questionIndex: input.questionIndex,
      selectedOptionIds: input.selectedOptionIds,
      textAnswer: input.textAnswer,
      isCorrect: evalResult.isCorrect,
      pointsEarned: evalResult.pointsEarned,
      responseMs,
      submittedAt: now,
    };

    // Atomic idempotency via HSETNX
    const ansKey = kAns(input.pin, input.questionIndex);
    const inserted = await this.redis.hsetnx(ansKey, player.id, JSON.stringify(record));
    if (inserted === 0) {
      const existingRaw = await this.redis.hget(ansKey, player.id);
      return {
        ok: true,
        alreadyAnswered: true,
        record: existingRaw ? (JSON.parse(existingRaw) as AnswerRecord) : record,
        showFeedback: meta.mode === "SELF_PACED",
      };
    }

    if (typeof input.tabSwitches === "number" && input.tabSwitches > player.tabSwitches) {
      player.tabSwitches = input.tabSwitches;
    }
    player.score += evalResult.pointsEarned;
    player.answeredCount += 1;
    player.totalResponseMs =
      meta.mode === "SELF_PACED"
        ? Math.max(1, now - meta.phaseStartedAt)
        : player.totalResponseMs + responseMs;
    if (q.type !== "POLL") {
      if (evalResult.isCorrect) player.correctCount += 1;
      player.streak = evalResult.newStreak;
    }

    const distKey = kDist(input.pin, input.questionIndex);
    const distOps: Promise<unknown>[] = [];
    if (q.type === "MULTI_SELECT" && input.selectedOptionIds?.length) {
      for (const optId of input.selectedOptionIds) {
        distOps.push(this.redis.hincrby(distKey, optId, 1));
      }
    } else {
      distOps.push(this.redis.hincrby(distKey, evalResult.normalizedChoiceKey, 1));
    }

    // Composite sortable ZSET score: primary = correctCount DESC, secondary = fastest totalResponseMs ASC
    const MAX_TIME_WINDOW = 10_000_000; // ~2.7 hours in ms
    const timeBonus = Math.max(0, MAX_TIME_WINDOW - Math.min(player.totalResponseMs, MAX_TIME_WINDOW));
    const compositeRankScore = player.correctCount * MAX_TIME_WINDOW + (player.answeredCount > 0 ? timeBonus : 0);

    await Promise.all([
      this.redis.hset(kPlayers(input.pin), player.id, JSON.stringify(player)),
      this.redis.zadd(kScores(input.pin), compositeRankScore, player.id),
      ...distOps,
      this.redis.expire(ansKey, ROOM_TTL_SECONDS),
      this.redis.expire(distKey, ROOM_TTL_SECONDS),
    ]);

    return {
      ok: true,
      alreadyAnswered: false,
      record,
      showFeedback: meta.mode === "SELF_PACED",
    };
  }

  async getPlayerPersonalState(pin: string, playerId: string): Promise<PlayerPersonalState | null> {
    const meta = await this.readMeta(pin);
    if (!meta) return null;
    const rawPlayer = await this.redis.hget(kPlayers(pin), playerId);
    if (!rawPlayer) return null;
    const player = JSON.parse(rawPlayer) as PlayerRecord;

    const [rankZero, totalPlayers, currentAnsRaw] = await Promise.all([
      this.redis.zrevrank(kScores(pin), playerId),
      this.redis.zcard(kScores(pin)),
      meta.currentQuestionIndex >= 0
        ? this.redis.hget(kAns(pin, meta.currentQuestionIndex), playerId)
        : Promise.resolve(null),
    ]);

    const answeredIndices: number[] = [];
    if (meta.mode === "SELF_PACED") {
      const checks = await Promise.all(
        Array.from({ length: meta.totalQuestions }, (_, idx) => this.redis.hget(kAns(pin, idx), playerId))
      );
      checks.forEach((v, idx) => {
        if (v) answeredIndices.push(idx);
      });
    } else if (currentAnsRaw && meta.currentQuestionIndex >= 0) {
      answeredIndices.push(meta.currentQuestionIndex);
    }

    return {
      player,
      rank: rankZero !== null ? rankZero + 1 : totalPlayers,
      totalPlayers,
      lastAnswer: currentAnsRaw ? (JSON.parse(currentAnsRaw) as AnswerRecord) : undefined,
      answeredIndices,
    };
  }

  async getLeaderboard(pin: string, limit = 10): Promise<LeaderboardEntry[]> {
    const stop = limit > 0 ? limit - 1 : -1;
    const entries = await this.redis.zrevrangeWithScores(kScores(pin), 0, stop);
    if (entries.length === 0) return [];

    const rawPlayers = await Promise.all(entries.map((e) => this.redis.hget(kPlayers(pin), e.member)));
    const result: LeaderboardEntry[] = [];
    entries.forEach((entry, idx) => {
      const raw = rawPlayers[idx];
      if (!raw) return;
      const p = JSON.parse(raw) as PlayerRecord;
      if (p.kicked) return;
      result.push({
        rank: result.length + 1,
        playerId: p.id,
        name: p.name,
        email: p.email,
        unit: p.unit,
        identifier: p.identifier,
        score: Math.round(p.score),
        correctCount: p.correctCount,
        streak: p.streak,
        avgResponseMs: p.answeredCount > 0 ? Math.round(p.totalResponseMs / p.answeredCount) : 0,
        totalResponseMs: Math.round(p.totalResponseMs),
      });
    });

    result.sort((a, b) => {
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      const aT = a.totalResponseMs > 0 ? a.totalResponseMs : Number.MAX_SAFE_INTEGER;
      const bT = b.totalResponseMs > 0 ? b.totalResponseMs : Number.MAX_SAFE_INTEGER;
      if (aT !== bT) return aT - bT;
      return b.score - a.score;
    });
    result.forEach((item, idx) => {
      item.rank = idx + 1;
    });

    return result;
  }

  async applyHostAction(input: HostActionInput): Promise<{ ok: boolean; error?: string; state?: RoomPublicState }> {
    const meta = await this.readMeta(input.pin);
    if (!meta) return { ok: false, error: "Room tidak ditemukan." };
    const questions = await this.readQuestions(input.pin);
    const now = Date.now();

    switch (input.action) {
      case "LOCK_ROOM":
        meta.locked = true;
        meta.version += 1;
        break;
      case "UNLOCK_ROOM":
        meta.locked = false;
        meta.version += 1;
        break;
      case "KICK_PLAYER": {
        if (!input.playerId) return { ok: false, error: "playerId wajib diisi." };
        const raw = await this.redis.hget(kPlayers(input.pin), input.playerId);
        if (raw) {
          const p = JSON.parse(raw) as PlayerRecord;
          p.kicked = true;
          await Promise.all([
            this.redis.hset(kPlayers(input.pin), p.id, JSON.stringify(p)),
            this.redis.zrem(kScores(input.pin), p.id),
          ]);
          meta.version += 1;
        }
        break;
      }
      case "START_QUIZ": {
        if (meta.mode === "SELF_PACED") {
          const durationMs = (meta.sessionDurationMin || 10) * 60_000;
          meta.phase = "QUESTION";
          meta.currentQuestionIndex = 0;
          meta.phaseStartedAt = now;
          meta.phaseEndsAt = now + durationMs;
        } else {
          const firstQ = questions[0];
          meta.phase = "QUESTION";
          meta.currentQuestionIndex = 0;
          meta.phaseStartedAt = now + START_SYNC_BUFFER_MS;
          meta.phaseEndsAt = meta.phaseStartedAt + (firstQ?.timeLimitSec ?? 20) * 1000;
        }
        meta.version += 1;
        break;
      }
      case "NEXT_PHASE": {
        if (meta.mode === "SELF_PACED") {
          if (meta.phase === "LOBBY") {
            const durationMs = (meta.sessionDurationMin || 10) * 60_000;
            meta.phase = "QUESTION";
            meta.currentQuestionIndex = 0;
            meta.phaseStartedAt = now;
            meta.phaseEndsAt = now + durationMs;
          } else if (meta.phase === "QUESTION") {
            meta.phase = "COUNTDOWN";
            meta.phaseStartedAt = now;
            meta.phaseEndsAt = now + PODIUM_COUNTDOWN_MS;
          } else if (meta.phase === "LEADERBOARD") {
            meta.phase = "COUNTDOWN";
            meta.phaseStartedAt = now;
            meta.phaseEndsAt = now + PODIUM_COUNTDOWN_MS;
          } else if (meta.phase === "COUNTDOWN") {
            meta.phase = "PODIUM";
            meta.phaseStartedAt = now;
            meta.phaseEndsAt = 0;
          }
          meta.version += 1;
          break;
        }
        if (meta.phase === "LOBBY") {
          const firstQ = questions[0];
          meta.phase = "QUESTION";
          meta.currentQuestionIndex = 0;
          meta.phaseStartedAt = now + START_SYNC_BUFFER_MS;
          meta.phaseEndsAt = meta.phaseStartedAt + (firstQ?.timeLimitSec ?? 20) * 1000;
        } else if (meta.phase === "QUESTION") {
          meta.phase = "REVEAL";
          meta.phaseStartedAt = now;
          meta.phaseEndsAt = 0;
        } else if (meta.phase === "REVEAL") {
          meta.phase = meta.currentQuestionIndex + 1 >= meta.totalQuestions ? "PODIUM" : "LEADERBOARD";
          meta.phaseStartedAt = now;
          meta.phaseEndsAt = 0;
        } else if (meta.phase === "LEADERBOARD") {
          const nextIdx = meta.currentQuestionIndex + 1;
          if (nextIdx >= meta.totalQuestions) {
            meta.phase = "PODIUM";
            meta.phaseStartedAt = now;
            meta.phaseEndsAt = 0;
          } else {
            const nextQ = questions[nextIdx];
            meta.phase = "QUESTION";
            meta.currentQuestionIndex = nextIdx;
            meta.phaseStartedAt = now + START_SYNC_BUFFER_MS;
            meta.phaseEndsAt = meta.phaseStartedAt + (nextQ?.timeLimitSec ?? 20) * 1000;
          }
        }
        meta.version += 1;
        break;
      }
      case "JUMP_QUESTION": {
        const idx = input.questionIndex ?? 0;
        if (idx < 0 || idx >= meta.totalQuestions) {
          return { ok: false, error: "Nomor soal di luar jangkauan." };
        }
        const targetQ = questions[idx];
        meta.phase = "QUESTION";
        meta.currentQuestionIndex = idx;
        meta.phaseStartedAt = now + START_SYNC_BUFFER_MS;
        meta.phaseEndsAt = meta.phaseStartedAt + (targetQ?.timeLimitSec ?? 20) * 1000;
        meta.version += 1;
        break;
      }
      case "END_QUIZ":
        meta.phase = "PODIUM";
        meta.phaseStartedAt = now;
        meta.phaseEndsAt = 0;
        meta.version += 1;
        break;

      case "RESTART_ROOM": {
        const delOps: Promise<unknown>[] = [
          this.redis.del(kPlayers(input.pin)),
          this.redis.del(kIdMap(input.pin)),
          this.redis.del(kScores(input.pin)),
        ];
        for (let idx = 0; idx < meta.totalQuestions; idx++) {
          delOps.push(this.redis.del(kAns(input.pin, idx)));
          delOps.push(this.redis.del(kDist(input.pin, idx)));
        }
        await Promise.all(delOps);
        meta.mode = "SELF_PACED";
        meta.selfPacedTotalTimeSec = undefined;
        meta.phase = "LOBBY";
        meta.locked = false;
        meta.currentQuestionIndex = -1;
        meta.phaseStartedAt = now;
        meta.phaseEndsAt = 0;
        meta.version += 1;
        break;
      }
    }

    await this.redis.set(kMeta(input.pin), JSON.stringify(meta), ROOM_TTL_SECONDS);
    const state = (await this.getPublicState(input.pin))!;
    roomEventBus.publish(input.pin, state);
    return { ok: true, state };
  }

  async getHostPlayers(pin: string): Promise<PlayerRecord[]> {
    const all = await this.redis.hgetall(kPlayers(pin));
    return Object.values(all)
      .map((raw) => JSON.parse(raw) as PlayerRecord)
      .filter((p) => !p.kicked)
      .sort((a, b) => b.joinedAt - a.joinedAt);
  }

  async getQuestionsForHost(pin: string): Promise<Question[] | null> {
    const meta = await this.readMeta(pin);
    if (!meta) return null;
    return this.readQuestions(pin);
  }

  async listActiveRooms(): Promise<ActiveRoomSummary[]> {
    const pins = await this.redis.smembers(kActivePins);
    if (pins.length === 0) return [];
    const results = await Promise.all(
      pins.map(async (pin) => {
        const meta = await this.readMeta(pin);
        if (!meta) {
          await this.redis.srem(kActivePins, pin);
          return null;
        }
        const playerCount = await this.redis.zcard(kScores(pin));
        return {
          pin: meta.pin,
          title: meta.title,
          organization: meta.organization,
          mode: meta.mode,
          phase: meta.phase,
          accessCode: meta.accessCode,
          accessGrantKey: meta.accessGrantKey,
          playerCount,
          totalQuestions: meta.totalQuestions,
          createdAt: meta.createdAt,
        } satisfies ActiveRoomSummary;
      })
    );
    return results
      .filter((r): r is ActiveRoomSummary => Boolean(r))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async exportFullSession(pin: string): Promise<RoomExportData | null> {
    const meta = await this.readMeta(pin);
    if (!meta) return null;
    const { hostTokenHash: _ignored, accessGrantKey: _ignoredKey, ...safeMeta } = meta;
    void _ignored;
    void _ignoredKey;

    const [questions, leaderboard, players] = await Promise.all([
      this.readQuestions(pin),
      this.getLeaderboard(pin, 0),
      this.getHostPlayers(pin),
    ]);

    const answersByQuestion: Record<number, AnswerRecord[]> = {};
    const questionAnalytics: QuestionAnalytics[] = [];

    for (let idx = 0; idx < questions.length; idx++) {
      const q = questions[idx];
      const [ansAll, distRaw] = await Promise.all([
        this.redis.hgetall(kAns(pin, idx)),
        this.redis.hgetall(kDist(pin, idx)),
      ]);
      const list = Object.values(ansAll).map((raw) => JSON.parse(raw) as AnswerRecord);
      answersByQuestion[idx] = list;

      const distribution: Record<string, number> = {};
      for (const [k, v] of Object.entries(distRaw)) {
        distribution[k] = Number(v) || 0;
      }

      const correctCount = list.filter((a) => a.isCorrect).length;
      const totalMs = list.reduce((sum, a) => sum + a.responseMs, 0);
      questionAnalytics.push({
        index: idx,
        prompt: q.prompt,
        type: q.type,
        totalAnswered: list.length,
        correctCount,
        accuracyPercent: list.length > 0 ? Math.round((correctCount / list.length) * 100) : 0,
        avgResponseMs: list.length > 0 ? Math.round(totalMs / list.length) : 0,
        distribution,
      });
    }

    return {
      meta: safeMeta,
      generatedAt: Date.now(),
      leaderboard,
      questionAnalytics,
      players,
      answersByQuestion,
    };
  }

  async listAdminUsers(): Promise<AdminUserPublic[]> {
    const all = await this.redis.hgetall(kAdminUsers);
    return Object.values(all)
      .map((raw) => {
        const rec = JSON.parse(raw) as AdminUserRecord;
        const { passwordHash: _ignored, ...pub } = rec;
        void _ignored;
        return pub;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async getAdminUserByUsername(username: string): Promise<AdminUserRecord | null> {
    const raw = await this.redis.hget(kAdminUsers, username.trim().toLowerCase());
    return raw ? (JSON.parse(raw) as AdminUserRecord) : null;
  }

  async createAdminUser(input: {
    username: string;
    displayName: string;
    passwordHash: string;
    createdBy: string;
  }): Promise<{ ok: boolean; error?: string; user?: AdminUserPublic }> {
    const key = input.username.trim().toLowerCase();
    const record: AdminUserRecord = {
      username: key,
      displayName: input.displayName.trim(),
      role: "ADMIN",
      passwordHash: input.passwordHash,
      createdBy: input.createdBy,
      createdAt: Date.now(),
    };
    const inserted = await this.redis.hsetnx(kAdminUsers, key, JSON.stringify(record));
    if (inserted === 0) {
      return { ok: false, error: `Username "${key}" sudah terdaftar.` };
    }
    const { passwordHash: _ignored, ...pub } = record;
    void _ignored;
    return { ok: true, user: pub };
  }

  async updateRoomSettings(input: {
    pin: string;
    newPin?: string;
    accessCode?: string;
    newAccessGrantKey?: string;
    sessionDurationMin?: number;
  }): Promise<{
    ok: boolean;
    error?: string;
    pin?: string;
    accessCode?: string;
    accessGrantKey?: string;
    state?: RoomPublicState;
  }> {
    const meta = await this.getRoomMeta(input.pin);
    if (!meta) return { ok: false, error: "Room tidak ditemukan." };
    if (meta.phase !== "LOBBY") {
      return {
        ok: false,
        error: "PIN, Kode Validator, dan Durasi hanya dapat diubah saat fase LOBBY (sebelum kuis dimulai).",
      };
    }

    const targetPin = input.newPin?.trim() || input.pin;
    if (!/^\d{6}$/.test(targetPin)) {
      return { ok: false, error: "PIN ruangan harus tepat 6 digit angka." };
    }

    if (targetPin !== input.pin) {
      const existing = await this.redis.get(kMeta(targetPin));
      if (existing) {
        return { ok: false, error: `PIN ${targetPin} sudah digunakan oleh ruangan lain.` };
      }
    }

    if (input.accessCode !== undefined) {
      const cleanCode = input.accessCode.trim().toUpperCase();
      if (cleanCode.length < 3 || cleanCode.length > 24) {
        return { ok: false, error: "Kode Validator harus 3–24 karakter." };
      }
      if (cleanCode !== meta.accessCode) {
        meta.accessCode = cleanCode;
        if (input.newAccessGrantKey) {
          meta.accessGrantKey = input.newAccessGrantKey;
        }
      }
    }

    if (input.sessionDurationMin !== undefined) {
      const mins = Math.max(1, Math.min(120, Math.round(input.sessionDurationMin)));
      meta.sessionDurationMin = mins;
      meta.selfPacedTotalTimeSec = mins * 60;
    }

    meta.pin = targetPin;
    meta.version += 1;

    if (targetPin !== input.pin) {
      const questionsRaw = await this.redis.get(kQuestions(input.pin));
      await this.redis.set(kMeta(targetPin), JSON.stringify(meta), ROOM_TTL_SECONDS);
      if (questionsRaw) {
        await this.redis.set(kQuestions(targetPin), questionsRaw, ROOM_TTL_SECONDS);
      }
      await this.redis.sadd(kActivePins, [targetPin]);
      await this.redis.srem(kActivePins, input.pin);
      await this.redis.del(kMeta(input.pin));
      await this.redis.del(kQuestions(input.pin));
    } else {
      await this.redis.set(kMeta(targetPin), JSON.stringify(meta), ROOM_TTL_SECONDS);
    }

    const state = await this.getPublicState(targetPin);
    return {
      ok: true,
      pin: targetPin,
      accessCode: meta.accessCode,
      accessGrantKey: meta.accessGrantKey,
      state: state ?? undefined,
    };
  }

  async deleteRoom(pin: string): Promise<{ ok: boolean; error?: string }> {
    const meta = await this.getRoomMeta(pin);
    if (!meta) {
      return { ok: false, error: "Ruangan tidak ditemukan." };
    }
    await this.redis.srem(kActivePins, pin);
    await this.redis.del(kMeta(pin));
    await this.redis.del(kQuestions(pin));
    await this.redis.del(kWhitelist(pin));
    await this.redis.del(kPlayers(pin));
    await this.redis.del(kIdMap(pin));
    await this.redis.del(kScores(pin));
    for (let i = 0; i < meta.totalQuestions; i++) {
      await this.redis.del(kAns(pin, i));
      await this.redis.del(kDist(pin, i));
    }
    return { ok: true };
  }

  async deleteAdminUser(username: string): Promise<{ ok: boolean; error?: string }> {
    const removed = await this.redis.hdel(kAdminUsers, username.trim().toLowerCase());
    if (removed === 0) {
      return { ok: false, error: "Akun admin tidak ditemukan." };
    }
    return { ok: true };
  }

  async getWheelLiveState(): Promise<WheelLiveState> {
    const raw = await this.redis.hget("bps:wheel:live", "default");
    if (raw) {
      try {
        return JSON.parse(raw) as WheelLiveState;
      } catch {
        // Fall through
      }
    }
    const initial = createInitialWheelLiveState();
    await this.saveWheelLiveState(initial);
    return initial;
  }

  async saveWheelLiveState(state: WheelLiveState): Promise<WheelLiveState> {
    const saved: WheelLiveState = {
      ...state,
      channelId: "default",
      updatedAt: Date.now(),
    };
    await this.redis.hset("bps:wheel:live", "default", JSON.stringify(saved));
    return saved;
  }

  async listWheelTemplates(): Promise<WheelTemplateSummary[]> {
    const all = await this.redis.hgetall("bps:wheel:templates");
    const list: WheelTemplateSummary[] = [];
    for (const raw of Object.values(all)) {
      try {
        const tpl = JSON.parse(raw) as WheelTemplate;
        list.push(toWheelTemplateSummary(tpl));
      } catch {
        // Ignore malformed
      }
    }
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getWheelTemplate(id: string): Promise<WheelTemplate | null> {
    const raw = await this.redis.hget("bps:wheel:templates", id);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as WheelTemplate;
    } catch {
      return null;
    }
  }

  async saveWheelTemplate(template: WheelTemplate): Promise<WheelTemplate> {
    const saved: WheelTemplate = {
      ...template,
      updatedAt: Date.now(),
    };
    await this.redis.hset("bps:wheel:templates", saved.id, JSON.stringify(saved));
    return saved;
  }

  async deleteWheelTemplate(id: string): Promise<{ ok: boolean; error?: string }> {
    const removed = await this.redis.hdel("bps:wheel:templates", id);
    if (removed === 0) {
      return { ok: false, error: "Template tidak ditemukan." };
    }
    return { ok: true };
  }
}
