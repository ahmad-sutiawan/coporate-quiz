import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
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

type BetterSqliteConstructor = new (filename: string) => Database.Database;

/**
 * High-performance SQLite Store Adapter (WAL Mode + 64MB RAM Cache).
 * Ideal for VPS Single-Node & Local Persistent Deployments — zero external DB server required.
 * Survives server restarts while sustaining 2,000+ concurrent participants effortlessly.
 */
export class SqliteStoreAdapter implements QuizStoreAdapter {
  readonly adapterName = "sqlite" as const;
  private db: Database.Database;
  private lastSweepAt = Date.now();

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    // Dynamic require keeps Vercel serverless bundles clean when SQLite is not enabled
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const BetterSqlite = require("better-sqlite3") as BetterSqliteConstructor;
    this.db = new BetterSqlite(dbPath);

    // Performance & concurrency pragmas for 2,000+ concurrent participants
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = NORMAL");
    this.db.pragma("temp_store = MEMORY");
    this.db.pragma("cache_size = -64000");
    this.db.pragma("busy_timeout = 5000");

    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS rooms (
        pin TEXT PRIMARY KEY,
        meta_json TEXT NOT NULL,
        questions_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS whitelists (
        pin TEXT NOT NULL,
        entry TEXT NOT NULL,
        PRIMARY KEY (pin, entry)
      );

      CREATE TABLE IF NOT EXISTS players (
        pin TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        unit TEXT,
        identifier TEXT,
        score INTEGER NOT NULL DEFAULT 0,
        correct_count INTEGER NOT NULL DEFAULT 0,
        answered_count INTEGER NOT NULL DEFAULT 0,
        streak INTEGER NOT NULL DEFAULT 0,
        total_response_ms INTEGER NOT NULL DEFAULT 0,
        tab_switches INTEGER NOT NULL DEFAULT 0,
        joined_at INTEGER NOT NULL,
        kicked INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (pin, id)
      );

      CREATE INDEX IF NOT EXISTS idx_players_email ON players(pin, email);
      CREATE INDEX IF NOT EXISTS idx_players_identifier ON players(pin, identifier);
      CREATE INDEX IF NOT EXISTS idx_players_leaderboard ON players(pin, kicked, score DESC, correct_count DESC);

      CREATE TABLE IF NOT EXISTS answers (
        pin TEXT NOT NULL,
        question_index INTEGER NOT NULL,
        player_id TEXT NOT NULL,
        selected_json TEXT,
        text_answer TEXT,
        is_correct INTEGER NOT NULL,
        points_earned INTEGER NOT NULL,
        response_ms INTEGER NOT NULL,
        submitted_at INTEGER NOT NULL,
        PRIMARY KEY (pin, question_index, player_id)
      );

      CREATE TABLE IF NOT EXISTS distributions (
        pin TEXT NOT NULL,
        question_index INTEGER NOT NULL,
        choice_key TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (pin, question_index, choice_key)
      );

      CREATE TABLE IF NOT EXISTS admin_users (
        username TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'ADMIN',
        password_hash TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wheel_live_state (
        channel_id TEXT PRIMARY KEY,
        state_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wheel_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        data_json TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  private sweepIfNeeded(): void {
    const now = Date.now();
    if (now - this.lastSweepAt < 60_000) return;
    this.lastSweepAt = now;
    const expired = this.db
      .prepare("SELECT pin FROM rooms WHERE expires_at <= ?")
      .all(now) as Array<{ pin: string }>;
    if (expired.length === 0) return;
    const delTx = this.db.transaction((pins: string[]) => {
      const delRoom = this.db.prepare("DELETE FROM rooms WHERE pin = ?");
      const delWl = this.db.prepare("DELETE FROM whitelists WHERE pin = ?");
      const delPl = this.db.prepare("DELETE FROM players WHERE pin = ?");
      const delAns = this.db.prepare("DELETE FROM answers WHERE pin = ?");
      const delDist = this.db.prepare("DELETE FROM distributions WHERE pin = ?");
      for (const pin of pins) {
        delRoom.run(pin);
        delWl.run(pin);
        delPl.run(pin);
        delAns.run(pin);
        delDist.run(pin);
      }
    });
    delTx(expired.map((r) => r.pin));
  }

  private readRoomRow(pin: string): { meta: RoomMeta; questions: Question[] } | null {
    this.sweepIfNeeded();
    const row = this.db
      .prepare("SELECT meta_json, questions_json, expires_at FROM rooms WHERE pin = ?")
      .get(pin) as { meta_json: string; questions_json: string; expires_at: number } | undefined;
    if (!row || row.expires_at <= Date.now()) return null;
    return {
      meta: JSON.parse(row.meta_json) as RoomMeta,
      questions: JSON.parse(row.questions_json) as Question[],
    };
  }

  private rowToPlayer(row: Record<string, unknown>): PlayerRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      email: String(row.email),
      unit: row.unit ? String(row.unit) : undefined,
      identifier: row.identifier ? String(row.identifier) : undefined,
      score: Number(row.score),
      correctCount: Number(row.correct_count),
      answeredCount: Number(row.answered_count),
      streak: Number(row.streak),
      totalResponseMs: Number(row.total_response_ms),
      tabSwitches: Number(row.tab_switches),
      joinedAt: Number(row.joined_at),
      kicked: Boolean(row.kicked),
    };
  }

  async createRoom(
    pin: string,
    quiz: QuizPackage,
    hostTokenHash: string,
    accessCode: string,
    accessGrantKey: string
  ): Promise<CreateRoomResult> {
    this.sweepIfNeeded();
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

    const insertTx = this.db.transaction(() => {
      this.db
        .prepare("INSERT OR REPLACE INTO rooms (pin, meta_json, questions_json, expires_at) VALUES (?, ?, ?, ?)")
        .run(pin, JSON.stringify(meta), JSON.stringify(quiz.questions), now + ROOM_TTL_SECONDS * 1000);

      const wlStmt = this.db.prepare("INSERT OR IGNORE INTO whitelists (pin, entry) VALUES (?, ?)");
      for (const item of quiz.settings.whitelist ?? []) {
        const clean = item.trim().toLowerCase();
        if (clean) wlStmt.run(pin, clean);
      }
    });
    insertTx();

    return { meta };
  }

  async getRoomMeta(pin: string): Promise<RoomMeta | null> {
    return this.readRoomRow(pin)?.meta ?? null;
  }

  async getLeaderboard(pin: string, limit = 10): Promise<LeaderboardEntry[]> {
    // Primary weight: correct_count DESC; Secondary: fastest total_response_ms ASC; Tertiary: score DESC
    const sql =
      limit > 0
        ? `SELECT * FROM players WHERE pin = ? AND kicked = 0
           ORDER BY correct_count DESC,
           CASE WHEN answered_count > 0 THEN total_response_ms ELSE 999999999 END ASC,
           score DESC
           LIMIT ?`
        : `SELECT * FROM players WHERE pin = ? AND kicked = 0
           ORDER BY correct_count DESC,
           CASE WHEN answered_count > 0 THEN total_response_ms ELSE 999999999 END ASC,
           score DESC`;

    const rows = (
      limit > 0 ? this.db.prepare(sql).all(pin, limit) : this.db.prepare(sql).all(pin)
    ) as Array<Record<string, unknown>>;

    return rows.map((r, idx) => {
      const p = this.rowToPlayer(r);
      return {
        rank: idx + 1,
        playerId: p.id,
        name: p.name,
        email: p.email,
        unit: p.unit,
        identifier: p.identifier,
        score: p.score,
        correctCount: p.correctCount,
        streak: p.streak,
        avgResponseMs: p.answeredCount > 0 ? Math.round(p.totalResponseMs / p.answeredCount) : 0,
        totalResponseMs: Math.round(p.totalResponseMs),
      };
    });
  }

  async getPublicState(pin: string): Promise<RoomPublicState | null> {
    const room = this.readRoomRow(pin);
    if (!room) return null;
    const { meta, questions } = room;

    if (advanceTimedMetaIfExpired(meta, Date.now())) {
      this.db.prepare("UPDATE rooms SET meta_json = ? WHERE pin = ?").run(JSON.stringify(meta), pin);
    }

    const playerCountRow = this.db
      .prepare("SELECT COUNT(*) as c FROM players WHERE pin = ? AND kicked = 0")
      .get(pin) as { c: number };
    const answeredCountRow =
      meta.currentQuestionIndex >= 0
        ? (this.db
            .prepare("SELECT COUNT(*) as c FROM answers WHERE pin = ? AND question_index = ?")
            .get(pin, meta.currentQuestionIndex) as { c: number })
        : { c: 0 };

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
      playerCount: playerCountRow.c,
      answeredCount: answeredCountRow.c,
      showScoreImmediately: meta.showScoreImmediately,
      sessionDurationMin: meta.sessionDurationMin ?? 10,
      selfPacedTotalTimeSec: meta.selfPacedTotalTimeSec,
      shuffleQuestions: meta.shuffleQuestions,
      shuffleOptions: meta.shuffleOptions,
    };

    if (meta.phase === "LOBBY") {
      const recent = this.db
        .prepare("SELECT id, name, unit FROM players WHERE pin = ? AND kicked = 0 ORDER BY joined_at DESC LIMIT 40")
        .all(pin) as Array<{ id: string; name: string; unit: string | null }>;
      state.recentPlayers = recent.map((r) => ({ id: r.id, name: r.name, unit: r.unit ?? undefined }));
    }

    if (meta.mode === "LIVE" && meta.currentQuestionIndex >= 0) {
      const q = questions[meta.currentQuestionIndex];
      if (q && (meta.phase === "QUESTION" || meta.phase === "REVEAL" || meta.phase === "COUNTDOWN")) {
        state.currentQuestion = toPublicQuestion(q, meta.currentQuestionIndex);
      }
      if (q && meta.phase === "REVEAL") {
        const distRows = this.db
          .prepare("SELECT choice_key, count FROM distributions WHERE pin = ? AND question_index = ?")
          .all(pin, meta.currentQuestionIndex) as Array<{ choice_key: string; count: number }>;
        const distribution: Record<string, number> = {};
        for (const d of distRows) distribution[d.choice_key] = d.count;

        const statsRow = this.db
          .prepare(
            "SELECT COUNT(*) as total, SUM(is_correct) as correct FROM answers WHERE pin = ? AND question_index = ?"
          )
          .get(pin, meta.currentQuestionIndex) as { total: number; correct: number | null };

        state.reveal = {
          questionIndex: meta.currentQuestionIndex,
          correctOptionIds: q.correctOptionIds,
          acceptedTexts: q.acceptedTexts,
          explanation: q.explanation,
          distribution,
          totalAnswered: statsRow.total,
          correctCount: statsRow.correct ?? 0,
        };
      }
    }

    if (meta.mode === "SELF_PACED" && (meta.phase === "QUESTION" || meta.phase === "PODIUM")) {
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
    const room = this.readRoomRow(input.pin);
    if (!room) {
      return { ok: false, status: 404, error: "Room dengan PIN tersebut tidak ditemukan atau sudah berakhir." };
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedId = input.identifier?.trim().toLowerCase() || "";

    if (room.meta.accessPolicy === "WHITELIST") {
      const checkStmt = this.db.prepare("SELECT 1 FROM whitelists WHERE pin = ? AND entry = ? LIMIT 1");
      const emailOk = Boolean(checkStmt.get(input.pin, normalizedEmail));
      const idOk = normalizedId !== "" && Boolean(checkStmt.get(input.pin, normalizedId));
      if (!emailOk && !idOk) {
        return {
          ok: false,
          status: 403,
          error: "Email atau NIP Anda tidak terdaftar dalam daftar peserta (Whitelist) sesi ini.",
        };
      }
    }

    const existingRow = (this.db
      .prepare("SELECT * FROM players WHERE pin = ? AND (email = ? OR (? != '' AND LOWER(identifier) = ?)) LIMIT 1")
      .get(input.pin, normalizedEmail, normalizedId, normalizedId) as Record<string, unknown> | undefined);

    if (existingRow) {
      const existing = this.rowToPlayer(existingRow);
      if (existing.kicked) {
        return { ok: false, status: 403, error: "Akses Anda telah dicabut oleh Host." };
      }
      return { ok: true, player: existing, reconnected: true };
    }

    if (room.meta.locked) {
      return { ok: false, status: 403, error: "Room sedang dikunci oleh Host." };
    }

    const now = Date.now();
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
      joinedAt: now,
    };

    this.db
      .prepare(
        `INSERT INTO players (pin, id, name, email, unit, identifier, score, correct_count, answered_count, streak, total_response_ms, tab_switches, joined_at, kicked)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, ?, 0)`
      )
      .run(
        input.pin,
        player.id,
        player.name,
        player.email,
        player.unit ?? null,
        player.identifier ?? null,
        now
      );

    return { ok: true, player, reconnected: false };
  }

  async submitAnswer(input: SubmitAnswerInput): Promise<SubmitAnswerResult> {
    const room = this.readRoomRow(input.pin);
    if (!room) return { ok: false, status: 404, error: "Room tidak ditemukan." };

    const playerRow = this.db
      .prepare("SELECT * FROM players WHERE pin = ? AND id = ?")
      .get(input.pin, input.playerId) as Record<string, unknown> | undefined;
    if (!playerRow) return { ok: false, status: 403, error: "Peserta tidak terdaftar." };
    const player = this.rowToPlayer(playerRow);
    if (player.kicked) return { ok: false, status: 403, error: "Akses peserta telah dicabut." };

    const q = room.questions[input.questionIndex];
    if (!q) return { ok: false, status: 400, error: "Nomor soal tidak valid." };

    const now = Date.now();
    if (advanceTimedMetaIfExpired(room.meta, now)) {
      this.db.prepare("UPDATE rooms SET meta_json = ? WHERE pin = ?").run(JSON.stringify(room.meta), input.pin);
    }
    let responseMs = 0;

    if (room.meta.mode === "LIVE") {
      if (room.meta.phase !== "QUESTION" || room.meta.currentQuestionIndex !== input.questionIndex) {
        return { ok: false, status: 409, error: "Waktu menjawab untuk soal ini sudah ditutup." };
      }
      if (room.meta.phaseEndsAt > 0 && now > room.meta.phaseEndsAt + LATE_GRACE_PERIOD_MS) {
        return { ok: false, status: 409, error: "Waktu habis." };
      }
      responseMs = Math.max(0, now - room.meta.phaseStartedAt);
    } else {
      if (room.meta.phase !== "QUESTION") {
        return { ok: false, status: 409, error: "Sesi kuis mandiri belum dimulai atau sudah ditutup." };
      }
      if (room.meta.phaseEndsAt > 0 && now > room.meta.phaseEndsAt + LATE_GRACE_PERIOD_MS) {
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

    const txResult = this.db.transaction(() => {
      const res = this.db
        .prepare(
          `INSERT OR IGNORE INTO answers
           (pin, question_index, player_id, selected_json, text_answer, is_correct, points_earned, response_ms, submitted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.pin,
          input.questionIndex,
          player.id,
          input.selectedOptionIds ? JSON.stringify(input.selectedOptionIds) : null,
          input.textAnswer ?? null,
          evalResult.isCorrect ? 1 : 0,
          evalResult.pointsEarned,
          responseMs,
          now
        );

      if (res.changes === 0) {
        return { alreadyAnswered: true };
      }

      const distStmt = this.db.prepare(
        `INSERT INTO distributions (pin, question_index, choice_key, count) VALUES (?, ?, ?, 1)
         ON CONFLICT(pin, question_index, choice_key) DO UPDATE SET count = count + 1`
      );
      if (q.type === "MULTI_SELECT" && input.selectedOptionIds?.length) {
        for (const optId of input.selectedOptionIds) {
          distStmt.run(input.pin, input.questionIndex, optId);
        }
      } else {
        distStmt.run(input.pin, input.questionIndex, evalResult.normalizedChoiceKey);
      }

      const nextTabs = Math.max(player.tabSwitches, input.tabSwitches ?? 0);
      const nextCorrect = player.correctCount + (q.type !== "POLL" && evalResult.isCorrect ? 1 : 0);
      const nextStreak = q.type !== "POLL" ? evalResult.newStreak : player.streak;
      const nextTotalMs =
        room.meta.mode === "SELF_PACED"
          ? Math.max(1, now - room.meta.phaseStartedAt)
          : player.totalResponseMs + responseMs;

      this.db
        .prepare(
          `UPDATE players
           SET score = score + ?, correct_count = ?, answered_count = answered_count + 1,
               streak = ?, total_response_ms = ?, tab_switches = ?
           WHERE pin = ? AND id = ?`
        )
        .run(
          evalResult.pointsEarned,
          nextCorrect,
          nextStreak,
          nextTotalMs,
          nextTabs,
          input.pin,
          player.id
        );

      return { alreadyAnswered: false };
    })();

    return {
      ok: true,
      alreadyAnswered: txResult.alreadyAnswered,
      record,
      showFeedback: room.meta.mode === "SELF_PACED",
    };
  }

  async getPlayerPersonalState(pin: string, playerId: string): Promise<PlayerPersonalState | null> {
    const room = this.readRoomRow(pin);
    if (!room) return null;

    const playerRow = this.db
      .prepare("SELECT * FROM players WHERE pin = ? AND id = ?")
      .get(pin, playerId) as Record<string, unknown> | undefined;
    if (!playerRow) return null;
    const player = this.rowToPlayer(playerRow);

    const fullBoard = await this.getLeaderboard(pin, 0);
    const rankIdx = fullBoard.findIndex((e) => e.playerId === playerId);

    const ansRows = this.db
      .prepare("SELECT * FROM answers WHERE pin = ? AND player_id = ? ORDER BY question_index ASC")
      .all(pin, playerId) as Array<Record<string, unknown>>;

    const answeredIndices: number[] = [];
    let lastAnswer: AnswerRecord | undefined;
    for (const r of ansRows) {
      const qIdx = Number(r.question_index);
      answeredIndices.push(qIdx);
      if (qIdx === room.meta.currentQuestionIndex) {
        lastAnswer = {
          playerId,
          questionIndex: qIdx,
          selectedOptionIds: r.selected_json ? (JSON.parse(String(r.selected_json)) as string[]) : undefined,
          textAnswer: r.text_answer ? String(r.text_answer) : undefined,
          isCorrect: Boolean(r.is_correct),
          pointsEarned: Number(r.points_earned),
          responseMs: Number(r.response_ms),
          submittedAt: Number(r.submitted_at),
        };
      }
    }

    return {
      player,
      rank: rankIdx >= 0 ? rankIdx + 1 : fullBoard.length,
      totalPlayers: fullBoard.length,
      lastAnswer,
      answeredIndices,
    };
  }

  async applyHostAction(input: HostActionInput): Promise<{ ok: boolean; error?: string; state?: RoomPublicState }> {
    const room = this.readRoomRow(input.pin);
    if (!room) return { ok: false, error: "Room tidak ditemukan." };
    const { meta, questions } = room;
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
        this.db.prepare("UPDATE players SET kicked = 1 WHERE pin = ? AND id = ?").run(input.pin, input.playerId);
        meta.version += 1;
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

      case "RESTART_ROOM":
        this.db.transaction(() => {
          this.db.prepare("DELETE FROM answers WHERE pin = ?").run(input.pin);
          this.db.prepare("DELETE FROM distributions WHERE pin = ?").run(input.pin);
          this.db.prepare("DELETE FROM players WHERE pin = ?").run(input.pin);
        })();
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

    this.db.prepare("UPDATE rooms SET meta_json = ? WHERE pin = ?").run(JSON.stringify(meta), input.pin);
    const state = (await this.getPublicState(input.pin))!;
    roomEventBus.publish(input.pin, state);
    return { ok: true, state };
  }

  async getHostPlayers(pin: string): Promise<PlayerRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM players WHERE pin = ? AND kicked = 0 ORDER BY joined_at DESC")
      .all(pin) as Array<Record<string, unknown>>;
    return rows.map((r) => this.rowToPlayer(r));
  }

  async getQuestionsForHost(pin: string): Promise<Question[] | null> {
    return this.readRoomRow(pin)?.questions ?? null;
  }

  async listActiveRooms(): Promise<ActiveRoomSummary[]> {
    this.sweepIfNeeded();
    const now = Date.now();
    const rows = this.db
      .prepare(
        `SELECT r.meta_json, (SELECT COUNT(*) FROM players p WHERE p.pin = r.pin AND p.kicked = 0) as player_count
         FROM rooms r WHERE r.expires_at > ?`
      )
      .all(now) as Array<{ meta_json: string; player_count: number }>;

    return rows
      .map((row) => {
        const meta = JSON.parse(row.meta_json) as RoomMeta;
        return {
          pin: meta.pin,
          title: meta.title,
          organization: meta.organization,
          mode: meta.mode,
          phase: meta.phase,
          accessCode: meta.accessCode,
          accessGrantKey: meta.accessGrantKey,
          playerCount: row.player_count,
          totalQuestions: meta.totalQuestions,
          createdAt: meta.createdAt,
        } satisfies ActiveRoomSummary;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async exportFullSession(pin: string): Promise<RoomExportData | null> {
    const room = this.readRoomRow(pin);
    if (!room) return null;

    const { hostTokenHash: _ignored, accessGrantKey: _ignoredKey, ...safeMeta } = room.meta;
    void _ignored;
    void _ignoredKey;

    const [leaderboard, players] = await Promise.all([
      this.getLeaderboard(pin, 0),
      this.getHostPlayers(pin),
    ]);

    const answersByQuestion: Record<number, AnswerRecord[]> = {};
    const questionAnalytics: QuestionAnalytics[] = [];

    room.questions.forEach((q, idx) => {
      const ansRows = this.db
        .prepare("SELECT * FROM answers WHERE pin = ? AND question_index = ?")
        .all(pin, idx) as Array<Record<string, unknown>>;

      const list: AnswerRecord[] = ansRows.map((r) => ({
        playerId: String(r.player_id),
        questionIndex: idx,
        selectedOptionIds: r.selected_json ? (JSON.parse(String(r.selected_json)) as string[]) : undefined,
        textAnswer: r.text_answer ? String(r.text_answer) : undefined,
        isCorrect: Boolean(r.is_correct),
        pointsEarned: Number(r.points_earned),
        responseMs: Number(r.response_ms),
        submittedAt: Number(r.submitted_at),
      }));
      answersByQuestion[idx] = list;

      const distRows = this.db
        .prepare("SELECT choice_key, count FROM distributions WHERE pin = ? AND question_index = ?")
        .all(pin, idx) as Array<{ choice_key: string; count: number }>;
      const distribution: Record<string, number> = {};
      for (const d of distRows) distribution[d.choice_key] = d.count;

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
    });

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
    const rows = this.db
      .prepare("SELECT username, display_name, role, created_by, created_at FROM admin_users ORDER BY created_at DESC")
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      username: String(r.username),
      displayName: String(r.display_name),
      role: (String(r.role) as "SUPER_ADMIN" | "ADMIN") || "ADMIN",
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
    }));
  }

  async getAdminUserByUsername(username: string): Promise<AdminUserRecord | null> {
    const key = username.trim().toLowerCase();
    const r = this.db
      .prepare("SELECT username, display_name, role, password_hash, created_by, created_at FROM admin_users WHERE username = ?")
      .get(key) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      username: String(r.username),
      displayName: String(r.display_name),
      role: (String(r.role) as "SUPER_ADMIN" | "ADMIN") || "ADMIN",
      passwordHash: String(r.password_hash),
      createdBy: String(r.created_by),
      createdAt: Number(r.created_at),
    };
  }

  async createAdminUser(input: {
    username: string;
    displayName: string;
    passwordHash: string;
    createdBy: string;
  }): Promise<{ ok: boolean; error?: string; user?: AdminUserPublic }> {
    const key = input.username.trim().toLowerCase();
    const now = Date.now();
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO admin_users (username, display_name, role, password_hash, created_by, created_at)
         VALUES (?, ?, 'ADMIN', ?, ?, ?)`
      )
      .run(key, input.displayName.trim(), input.passwordHash, input.createdBy, now);
    if (res.changes === 0) {
      return { ok: false, error: `Username "${key}" sudah terdaftar.` };
    }
    return {
      ok: true,
      user: {
        username: key,
        displayName: input.displayName.trim(),
        role: "ADMIN",
        createdBy: input.createdBy,
        createdAt: now,
      },
    };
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
    const room = this.readRoomRow(input.pin);
    if (!room) return { ok: false, error: "Room tidak ditemukan." };
    const { meta } = room;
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
      const existing = this.db.prepare("SELECT pin FROM rooms WHERE pin = ?").get(targetPin);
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
    const now = Date.now();

    const tx = this.db.transaction(() => {
      if (targetPin !== input.pin) {
        this.db.prepare("UPDATE rooms SET pin = ?, meta_json = ?, updated_at = ? WHERE pin = ?").run(
          targetPin,
          JSON.stringify(meta),
          now,
          input.pin
        );
        this.db.prepare("UPDATE players SET pin = ? WHERE pin = ?").run(targetPin, input.pin);
        this.db.prepare("UPDATE answers SET pin = ? WHERE pin = ?").run(targetPin, input.pin);
        this.db.prepare("UPDATE distributions SET pin = ? WHERE pin = ?").run(targetPin, input.pin);
      } else {
        this.db.prepare("UPDATE rooms SET meta_json = ?, updated_at = ? WHERE pin = ?").run(
          JSON.stringify(meta),
          now,
          input.pin
        );
      }
    });
    tx();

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
    const existing = this.db.prepare("SELECT pin FROM rooms WHERE pin = ?").get(pin);
    if (!existing) {
      return { ok: false, error: "Ruangan tidak ditemukan." };
    }
    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM answers WHERE pin = ?").run(pin);
      this.db.prepare("DELETE FROM distributions WHERE pin = ?").run(pin);
      this.db.prepare("DELETE FROM players WHERE pin = ?").run(pin);
      this.db.prepare("DELETE FROM rooms WHERE pin = ?").run(pin);
    });
    tx();
    return { ok: true };
  }

  async deleteAdminUser(username: string): Promise<{ ok: boolean; error?: string }> {
    const key = username.trim().toLowerCase();
    const res = this.db.prepare("DELETE FROM admin_users WHERE username = ?").run(key);
    if (res.changes === 0) {
      return { ok: false, error: "Akun admin tidak ditemukan." };
    }
    return { ok: true };
  }

  async getWheelLiveState(): Promise<WheelLiveState> {
    const row = this.db
      .prepare("SELECT state_json FROM wheel_live_state WHERE channel_id = ?")
      .get("default") as { state_json: string } | undefined;
    if (row) {
      try {
        return JSON.parse(row.state_json) as WheelLiveState;
      } catch {
        // Fall through to recreate initial state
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
    this.db
      .prepare(
        `INSERT INTO wheel_live_state (channel_id, state_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(channel_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`
      )
      .run("default", JSON.stringify(saved), saved.updatedAt);
    return saved;
  }

  async listWheelTemplates(): Promise<WheelTemplateSummary[]> {
    const rows = this.db
      .prepare("SELECT data_json FROM wheel_templates ORDER BY updated_at DESC")
      .all() as Array<{ data_json: string }>;
    const list: WheelTemplateSummary[] = [];
    for (const row of rows) {
      try {
        const tpl = JSON.parse(row.data_json) as WheelTemplate;
        list.push(toWheelTemplateSummary(tpl));
      } catch {
        // Ignore malformed record
      }
    }
    return list;
  }

  async getWheelTemplate(id: string): Promise<WheelTemplate | null> {
    const row = this.db
      .prepare("SELECT data_json FROM wheel_templates WHERE id = ?")
      .get(id) as { data_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.data_json) as WheelTemplate;
    } catch {
      return null;
    }
  }

  async saveWheelTemplate(template: WheelTemplate): Promise<WheelTemplate> {
    const saved: WheelTemplate = {
      ...template,
      updatedAt: Date.now(),
    };
    this.db
      .prepare(
        `INSERT INTO wheel_templates (id, name, data_json, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           data_json = excluded.data_json,
           updated_at = excluded.updated_at`
      )
      .run(
        saved.id,
        saved.name,
        JSON.stringify(saved),
        saved.createdBy,
        saved.createdAt,
        saved.updatedAt
      );
    return saved;
  }

  async deleteWheelTemplate(id: string): Promise<{ ok: boolean; error?: string }> {
    const res = this.db.prepare("DELETE FROM wheel_templates WHERE id = ?").run(id);
    if (res.changes === 0) {
      return { ok: false, error: "Template tidak ditemukan." };
    }
    return { ok: true };
  }
}
