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

interface MemoryRoom {
  meta: RoomMeta;
  questions: Question[];
  whitelist: Set<string>;
  players: Map<string, PlayerRecord>;
  identifierToPlayerId: Map<string, string>;
  answers: Map<number, Map<string, AnswerRecord>>; // qIdx -> playerId -> AnswerRecord
  distributions: Map<number, Map<string, number>>; // qIdx -> choiceKey -> count
  expiresAt: number;
}

export class MemoryStoreAdapter implements QuizStoreAdapter {
  readonly adapterName = "memory" as const;
  private rooms = new Map<string, MemoryRoom>();
  private adminUsers = new Map<string, AdminUserRecord>();
  private wheelLiveState: WheelLiveState | null = null;
  private wheelTemplates = new Map<string, WheelTemplate>();
  private lastSweepAt = Date.now();

  private sweepIfNeeded(): void {
    const now = Date.now();
    if (now - this.lastSweepAt < 60_000) return;
    this.lastSweepAt = now;
    for (const [pin, room] of this.rooms.entries()) {
      if (room.expiresAt <= now) {
        this.rooms.delete(pin);
      }
    }
  }

  private getRoom(pin: string): MemoryRoom | null {
    this.sweepIfNeeded();
    const room = this.rooms.get(pin);
    if (!room) return null;
    if (room.expiresAt <= Date.now()) {
      this.rooms.delete(pin);
      return null;
    }
    return room;
  }

  private buildLeaderboard(room: MemoryRoom, limit = 10): LeaderboardEntry[] {
    const activePlayers = Array.from(room.players.values()).filter((p) => !p.kicked);
    // Primary weight: highest correctCount DESC; Secondary weight: fastest totalResponseMs ASC; Tertiary: score DESC
    activePlayers.sort((a, b) => {
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      const aTotal = a.answeredCount > 0 ? a.totalResponseMs : Number.MAX_SAFE_INTEGER;
      const bTotal = b.answeredCount > 0 ? b.totalResponseMs : Number.MAX_SAFE_INTEGER;
      if (aTotal !== bTotal) return aTotal - bTotal;
      return b.score - a.score;
    });

    const sliced = limit > 0 ? activePlayers.slice(0, limit) : activePlayers;
    return sliced.map((p, idx) => ({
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
    }));
  }

  private buildPublicState(room: MemoryRoom): RoomPublicState {
    const { meta } = room;
    const now = Date.now();
    const activePlayers = Array.from(room.players.values()).filter((p) => !p.kicked);
    const currentAnsMap =
      meta.currentQuestionIndex >= 0 ? room.answers.get(meta.currentQuestionIndex) : undefined;

    const base: RoomPublicState = {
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
      serverTime: now,
      playerCount: activePlayers.length,
      answeredCount: currentAnsMap?.size ?? 0,
      showScoreImmediately: meta.showScoreImmediately,
      sessionDurationMin: meta.sessionDurationMin ?? 10,
      selfPacedTotalTimeSec: meta.selfPacedTotalTimeSec,
      shuffleQuestions: meta.shuffleQuestions,
      shuffleOptions: meta.shuffleOptions,
    };

    if (meta.phase === "LOBBY") {
      base.recentPlayers = activePlayers
        .slice(-40)
        .reverse()
        .map((p) => ({ id: p.id, name: p.name, unit: p.unit }));
    }

    if (meta.mode === "LIVE" && meta.currentQuestionIndex >= 0) {
      const q = room.questions[meta.currentQuestionIndex];
      if (q && (meta.phase === "QUESTION" || meta.phase === "REVEAL" || meta.phase === "COUNTDOWN")) {
        base.currentQuestion = toPublicQuestion(q, meta.currentQuestionIndex);
      }

      if (q && meta.phase === "REVEAL") {
        const distMap = room.distributions.get(meta.currentQuestionIndex) ?? new Map<string, number>();
        const distribution: Record<string, number> = {};
        for (const [k, v] of distMap.entries()) {
          distribution[k] = v;
        }
        let correctCount = 0;
        if (currentAnsMap) {
          for (const ans of currentAnsMap.values()) {
            if (ans.isCorrect) correctCount++;
          }
        }
        base.reveal = {
          questionIndex: meta.currentQuestionIndex,
          correctOptionIds: q.correctOptionIds,
          acceptedTexts: q.acceptedTexts,
          explanation: q.explanation,
          distribution,
          totalAnswered: currentAnsMap?.size ?? 0,
          correctCount,
        };
      }
    }

    if (meta.mode === "SELF_PACED" && (meta.phase === "QUESTION" || meta.phase === "PODIUM")) {
      base.selfPacedQuestions = room.questions.map((q, idx) => toPublicQuestion(q, idx));
    }

    if (
      meta.phase === "LEADERBOARD" ||
      meta.phase === "COUNTDOWN" ||
      meta.phase === "PODIUM" ||
      (meta.mode === "SELF_PACED" && meta.phase === "QUESTION")
    ) {
      base.leaderboard = this.buildLeaderboard(room, 10);
    }

    return base;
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

    const whitelistSet = new Set(
      (quiz.settings.whitelist ?? []).map((item) => item.trim().toLowerCase()).filter(Boolean)
    );

    this.rooms.set(pin, {
      meta,
      questions: quiz.questions,
      whitelist: whitelistSet,
      players: new Map(),
      identifierToPlayerId: new Map(),
      answers: new Map(),
      distributions: new Map(),
      expiresAt: now + ROOM_TTL_SECONDS * 1000,
    });

    return { meta };
  }

  async getRoomMeta(pin: string): Promise<RoomMeta | null> {
    return this.getRoom(pin)?.meta ?? null;
  }

  async getPublicState(pin: string): Promise<RoomPublicState | null> {
    const room = this.getRoom(pin);
    if (!room) return null;
    advanceTimedMetaIfExpired(room.meta, Date.now());
    return this.buildPublicState(room);
  }

  async joinPlayer(input: JoinPlayerInput): Promise<JoinPlayerResult> {
    const room = this.getRoom(input.pin);
    if (!room) {
      return { ok: false, status: 404, error: "Room dengan PIN tersebut tidak ditemukan atau sudah berakhir." };
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    const normalizedId = input.identifier?.trim().toLowerCase() || "";

    if (room.meta.accessPolicy === "WHITELIST") {
      const emailAllowed = room.whitelist.has(normalizedEmail);
      const idAllowed = normalizedId !== "" && room.whitelist.has(normalizedId);
      if (!emailAllowed && !idAllowed) {
        return {
          ok: false,
          status: 403,
          error: "Email atau NIP Anda tidak terdaftar dalam daftar peserta (Whitelist) sesi ini.",
        };
      }
    }

    // Reconnect if same Email (or same NIP) already joined — prevents duplicate entries
    const existingId =
      room.identifierToPlayerId.get(normalizedEmail) ||
      (normalizedId ? room.identifierToPlayerId.get(normalizedId) : undefined);

    if (existingId) {
      const existing = room.players.get(existingId);
      if (existing) {
        if (existing.kicked) {
          return { ok: false, status: 403, error: "Akses Anda telah dicabut oleh Host." };
        }
        return { ok: true, player: existing, reconnected: true };
      }
    }

    if (room.meta.locked) {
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

    room.players.set(player.id, player);
    room.identifierToPlayerId.set(normalizedEmail, player.id);
    if (normalizedId) {
      room.identifierToPlayerId.set(normalizedId, player.id);
    }

    return { ok: true, player, reconnected: false };
  }

  async submitAnswer(input: SubmitAnswerInput): Promise<SubmitAnswerResult> {
    const room = this.getRoom(input.pin);
    if (!room) {
      return { ok: false, status: 404, error: "Room tidak ditemukan." };
    }

    const player = room.players.get(input.playerId);
    if (!player || player.kicked) {
      return { ok: false, status: 403, error: "Peserta tidak terdaftar atau telah dikeluarkan." };
    }

    if (typeof input.tabSwitches === "number" && input.tabSwitches > player.tabSwitches) {
      player.tabSwitches = input.tabSwitches;
    }

    const q = room.questions[input.questionIndex];
    if (!q) {
      return { ok: false, status: 400, error: "Nomor soal tidak valid." };
    }

    const now = Date.now();
    advanceTimedMetaIfExpired(room.meta, now);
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

    let qAnswers = room.answers.get(input.questionIndex);
    if (!qAnswers) {
      qAnswers = new Map();
      room.answers.set(input.questionIndex, qAnswers);
    }

    // Idempotency: 1 answer per player per question
    const existing = qAnswers.get(player.id);
    if (existing) {
      return {
        ok: true,
        alreadyAnswered: true,
        record: existing,
        showFeedback: room.meta.mode === "SELF_PACED",
      };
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

    qAnswers.set(player.id, record);

    // Update distribution counts O(1)
    let dist = room.distributions.get(input.questionIndex);
    if (!dist) {
      dist = new Map();
      room.distributions.set(input.questionIndex, dist);
    }
    if (q.type === "MULTI_SELECT" && input.selectedOptionIds?.length) {
      for (const optId of input.selectedOptionIds) {
        dist.set(optId, (dist.get(optId) ?? 0) + 1);
      }
    } else {
      dist.set(evalResult.normalizedChoiceKey, (dist.get(evalResult.normalizedChoiceKey) ?? 0) + 1);
    }

    // Update player totals
    player.score += evalResult.pointsEarned;
    player.answeredCount += 1;
    // In SELF_PACED mode, totalResponseMs records true wall-clock time from Quiz Start -> Finish
    if (room.meta.mode === "SELF_PACED") {
      player.totalResponseMs = Math.max(1, now - room.meta.phaseStartedAt);
    } else {
      player.totalResponseMs += responseMs;
    }
    if (q.type !== "POLL") {
      if (evalResult.isCorrect) player.correctCount += 1;
      player.streak = evalResult.newStreak;
    }

    return {
      ok: true,
      alreadyAnswered: false,
      record,
      showFeedback: room.meta.mode === "SELF_PACED",
    };
  }

  async getPlayerPersonalState(pin: string, playerId: string): Promise<PlayerPersonalState | null> {
    const room = this.getRoom(pin);
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;

    const fullBoard = this.buildLeaderboard(room, 0);
    const rankIdx = fullBoard.findIndex((entry) => entry.playerId === playerId);
    const answeredIndices: number[] = [];
    let lastAnswer: AnswerRecord | undefined;

    for (const [qIdx, ansMap] of room.answers.entries()) {
      const rec = ansMap.get(playerId);
      if (rec) {
        answeredIndices.push(qIdx);
        if (qIdx === room.meta.currentQuestionIndex) {
          lastAnswer = rec;
        }
      }
    }

    return {
      player,
      rank: rankIdx >= 0 ? rankIdx + 1 : fullBoard.length,
      totalPlayers: fullBoard.length,
      lastAnswer,
      answeredIndices: answeredIndices.sort((a, b) => a - b),
    };
  }

  async getLeaderboard(pin: string, limit = 10): Promise<LeaderboardEntry[]> {
    const room = this.getRoom(pin);
    if (!room) return [];
    return this.buildLeaderboard(room, limit);
  }

  async applyHostAction(input: HostActionInput): Promise<{ ok: boolean; error?: string; state?: RoomPublicState }> {
    const room = this.getRoom(input.pin);
    if (!room) return { ok: false, error: "Room tidak ditemukan." };

    const { meta } = room;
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
        const target = room.players.get(input.playerId);
        if (target) {
          target.kicked = true;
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
          const firstQ = room.questions[0];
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
          const firstQ = room.questions[0];
          meta.phase = "QUESTION";
          meta.currentQuestionIndex = 0;
          meta.phaseStartedAt = now + START_SYNC_BUFFER_MS;
          meta.phaseEndsAt = meta.phaseStartedAt + (firstQ?.timeLimitSec ?? 20) * 1000;
        } else if (meta.phase === "QUESTION") {
          meta.phase = "REVEAL";
          meta.phaseStartedAt = now;
          meta.phaseEndsAt = 0;
        } else if (meta.phase === "REVEAL") {
          if (meta.currentQuestionIndex + 1 >= meta.totalQuestions) {
            meta.phase = "PODIUM";
          } else {
            meta.phase = "LEADERBOARD";
          }
          meta.phaseStartedAt = now;
          meta.phaseEndsAt = 0;
        } else if (meta.phase === "LEADERBOARD") {
          const nextIdx = meta.currentQuestionIndex + 1;
          if (nextIdx >= meta.totalQuestions) {
            meta.phase = "PODIUM";
            meta.phaseStartedAt = now;
            meta.phaseEndsAt = 0;
          } else {
            const nextQ = room.questions[nextIdx];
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
        const targetQ = room.questions[idx];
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
        room.answers.clear();
        room.distributions.clear();
        room.players.clear();
        room.identifierToPlayerId.clear();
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

    const state = this.buildPublicState(room);
    roomEventBus.publish(input.pin, state);
    return { ok: true, state };
  }

  async getHostPlayers(pin: string): Promise<PlayerRecord[]> {
    const room = this.getRoom(pin);
    if (!room) return [];
    return Array.from(room.players.values())
      .filter((p) => !p.kicked)
      .sort((a, b) => b.joinedAt - a.joinedAt);
  }

  async getQuestionsForHost(pin: string): Promise<Question[] | null> {
    return this.getRoom(pin)?.questions ?? null;
  }

  async listActiveRooms(): Promise<ActiveRoomSummary[]> {
    this.sweepIfNeeded();
    const now = Date.now();
    const summaries: ActiveRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.expiresAt <= now) continue;
      let activeCount = 0;
      for (const p of room.players.values()) {
        if (!p.kicked) activeCount++;
      }
      summaries.push({
        pin: room.meta.pin,
        title: room.meta.title,
        organization: room.meta.organization,
        mode: room.meta.mode,
        phase: room.meta.phase,
        accessCode: room.meta.accessCode,
        accessGrantKey: room.meta.accessGrantKey,
        playerCount: activeCount,
        totalQuestions: room.meta.totalQuestions,
        createdAt: room.meta.createdAt,
      });
    }
    return summaries.sort((a, b) => b.createdAt - a.createdAt);
  }

  async exportFullSession(pin: string): Promise<RoomExportData | null> {
    const room = this.getRoom(pin);
    if (!room) return null;

    const { hostTokenHash: _ignored, accessGrantKey: _ignoredKey, ...safeMeta } = room.meta;
    void _ignored;
    void _ignoredKey;

    const leaderboard = this.buildLeaderboard(room, 0);
    const players = Array.from(room.players.values()).filter((p) => !p.kicked);
    const answersByQuestion: Record<number, AnswerRecord[]> = {};
    const questionAnalytics: QuestionAnalytics[] = [];

    room.questions.forEach((q, idx) => {
      const ansMap = room.answers.get(idx);
      const list = ansMap ? Array.from(ansMap.values()) : [];
      answersByQuestion[idx] = list;

      const distMap = room.distributions.get(idx) ?? new Map<string, number>();
      const distribution: Record<string, number> = {};
      for (const [k, v] of distMap.entries()) {
        distribution[k] = v;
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
    return Array.from(this.adminUsers.values())
      .map(({ passwordHash: _ignored, ...pub }) => {
        void _ignored;
        return pub;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async getAdminUserByUsername(username: string): Promise<AdminUserRecord | null> {
    return this.adminUsers.get(username.trim().toLowerCase()) ?? null;
  }

  async createAdminUser(input: {
    username: string;
    displayName: string;
    passwordHash: string;
    createdBy: string;
  }): Promise<{ ok: boolean; error?: string; user?: AdminUserPublic }> {
    const key = input.username.trim().toLowerCase();
    if (this.adminUsers.has(key)) {
      return { ok: false, error: `Username "${key}" sudah terdaftar.` };
    }
    const record: AdminUserRecord = {
      username: key,
      displayName: input.displayName.trim(),
      role: "ADMIN",
      passwordHash: input.passwordHash,
      createdBy: input.createdBy,
      createdAt: Date.now(),
    };
    this.adminUsers.set(key, record);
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
    const room = this.rooms.get(input.pin);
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
    if (targetPin !== input.pin && this.rooms.has(targetPin)) {
      return { ok: false, error: `PIN ${targetPin} sudah digunakan oleh ruangan lain.` };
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
      this.rooms.delete(input.pin);
      this.rooms.set(targetPin, room);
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
    if (!this.rooms.has(pin)) {
      return { ok: false, error: "Ruangan tidak ditemukan." };
    }
    this.rooms.delete(pin);
    return { ok: true };
  }

  async deleteAdminUser(username: string): Promise<{ ok: boolean; error?: string }> {
    const key = username.trim().toLowerCase();
    if (!this.adminUsers.has(key)) {
      return { ok: false, error: "Akun admin tidak ditemukan." };
    }
    this.adminUsers.delete(key);
    return { ok: true };
  }

  async getWheelLiveState(): Promise<WheelLiveState> {
    if (!this.wheelLiveState) {
      this.wheelLiveState = createInitialWheelLiveState();
    }
    return structuredClone(this.wheelLiveState);
  }

  async saveWheelLiveState(state: WheelLiveState): Promise<WheelLiveState> {
    const saved: WheelLiveState = structuredClone({
      ...state,
      channelId: "default",
      updatedAt: Date.now(),
    });
    this.wheelLiveState = saved;
    return structuredClone(saved);
  }

  async listWheelTemplates(): Promise<WheelTemplateSummary[]> {
    return Array.from(this.wheelTemplates.values())
      .map((tpl) => toWheelTemplateSummary(tpl))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getWheelTemplate(id: string): Promise<WheelTemplate | null> {
    const tpl = this.wheelTemplates.get(id);
    return tpl ? structuredClone(tpl) : null;
  }

  async saveWheelTemplate(template: WheelTemplate): Promise<WheelTemplate> {
    const saved: WheelTemplate = structuredClone({
      ...template,
      updatedAt: Date.now(),
    });
    this.wheelTemplates.set(saved.id, saved);
    return structuredClone(saved);
  }

  async deleteWheelTemplate(id: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.wheelTemplates.has(id)) {
      return { ok: false, error: "Template tidak ditemukan." };
    }
    this.wheelTemplates.delete(id);
    return { ok: true };
  }
}
