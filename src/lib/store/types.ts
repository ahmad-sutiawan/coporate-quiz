import type {
  ActiveRoomSummary,
  AdminUserPublic,
  AdminUserRecord,
  AnswerRecord,
  LeaderboardEntry,
  PlayerPersonalState,
  PlayerRecord,
  PublicQuestion,
  Question,
  QuizPackage,
  RoomExportData,
  RoomMeta,
  RoomPublicState,
} from "@/types/quiz";
import type {
  WheelLiveState,
  WheelTemplate,
  WheelTemplateSummary,
} from "@/lib/wheel";

export const ROOM_TTL_SECONDS = 60 * 60 * 24; // 24 hours ephemeral TTL
export const START_SYNC_BUFFER_MS = 1500; // Synchronized start buffer for 2,000+ participants
export const LATE_GRACE_PERIOD_MS = 1500; // Network grace window for answer submission
export const FINAL_LEADERBOARD_PAUSE_MS = 60_000; // 1 minute pause showing final standings before 10s countdown
export const PODIUM_COUNTDOWN_MS = 10_000; // 10-second dramatic countdown before Podium reveal

export interface CreateRoomResult {
  meta: RoomMeta;
}

export interface JoinPlayerInput {
  pin: string;
  playerId: string;
  name: string;
  email: string;
  unit?: string;
  identifier?: string;
}

export interface JoinPlayerResult {
  ok: boolean;
  error?: string;
  status?: number;
  player?: PlayerRecord;
  reconnected?: boolean;
}

export interface SubmitAnswerInput {
  pin: string;
  playerId: string;
  questionIndex: number;
  selectedOptionIds?: string[];
  textAnswer?: string;
  tabSwitches?: number;
  clientElapsedMs?: number;
}

export interface SubmitAnswerResult {
  ok: boolean;
  error?: string;
  status?: number;
  alreadyAnswered?: boolean;
  record?: AnswerRecord;
  showFeedback?: boolean;
}

export interface HostActionInput {
  pin: string;
  action:
    | "START_QUIZ"
    | "NEXT_PHASE"
    | "JUMP_QUESTION"
    | "LOCK_ROOM"
    | "UNLOCK_ROOM"
    | "KICK_PLAYER"
    | "END_QUIZ"
    | "RESTART_ROOM";
  questionIndex?: number;
  playerId?: string;
}

export interface QuizStoreAdapter {
  readonly adapterName: "upstash-redis" | "ioredis" | "sqlite" | "memory";

  createRoom(
    pin: string,
    quiz: QuizPackage,
    hostTokenHash: string,
    accessCode: string,
    accessGrantKey: string
  ): Promise<CreateRoomResult>;
  getRoomMeta(pin: string): Promise<RoomMeta | null>;
  getPublicState(pin: string): Promise<RoomPublicState | null>;
  joinPlayer(input: JoinPlayerInput): Promise<JoinPlayerResult>;
  submitAnswer(input: SubmitAnswerInput): Promise<SubmitAnswerResult>;
  getPlayerPersonalState(pin: string, playerId: string): Promise<PlayerPersonalState | null>;
  getLeaderboard(pin: string, limit?: number): Promise<LeaderboardEntry[]>;
  applyHostAction(input: HostActionInput): Promise<{ ok: boolean; error?: string; state?: RoomPublicState }>;
  updateRoomSettings(input: {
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
  }>;
  getHostPlayers(pin: string): Promise<PlayerRecord[]>;
  getQuestionsForHost(pin: string): Promise<Question[] | null>;
  listActiveRooms(): Promise<ActiveRoomSummary[]>;
  deleteRoom(pin: string): Promise<{ ok: boolean; error?: string }>;
  exportFullSession(pin: string): Promise<RoomExportData | null>;

  // Multi-admin account management
  listAdminUsers(): Promise<AdminUserPublic[]>;
  getAdminUserByUsername(username: string): Promise<AdminUserRecord | null>;
  createAdminUser(input: {
    username: string;
    displayName: string;
    passwordHash: string;
    createdBy: string;
  }): Promise<{ ok: boolean; error?: string; user?: AdminUserPublic }>;
  deleteAdminUser(username: string): Promise<{ ok: boolean; error?: string }>;

  // Persistent Spinning Wheel (Dual-Screen Live State & Templates)
  getWheelLiveState(): Promise<WheelLiveState>;
  saveWheelLiveState(state: WheelLiveState): Promise<WheelLiveState>;
  listWheelTemplates(): Promise<WheelTemplateSummary[]>;
  getWheelTemplate(id: string): Promise<WheelTemplate | null>;
  saveWheelTemplate(template: WheelTemplate): Promise<WheelTemplate>;
  deleteWheelTemplate(id: string): Promise<{ ok: boolean; error?: string }>;
}

export function toPublicQuestion(q: Question, index: number): PublicQuestion {
  return {
    id: q.id,
    index,
    type: q.type,
    prompt: q.prompt,
    options: q.options,
    timeLimitSec: q.timeLimitSec,
    points: q.points,
  };
}

/**
 * Deterministic server-side timed phase state machine:
 *   QUESTION (sessionDurationMin) -> COUNTDOWN (10s "Waktu Habis!" alert + 10..1) -> PODIUM
 * Returns true if meta mutated and must be persisted.
 */
export function advanceTimedMetaIfExpired(meta: RoomMeta, now: number): boolean {
  if (meta.mode !== "SELF_PACED") return false;
  let changed = false;

  for (let guard = 0; guard < 3; guard++) {
    if (meta.phase === "QUESTION" && meta.phaseEndsAt > 0 && now >= meta.phaseEndsAt) {
      const boundary = meta.phaseEndsAt;
      meta.phase = "COUNTDOWN";
      meta.phaseStartedAt = boundary;
      meta.phaseEndsAt = boundary + PODIUM_COUNTDOWN_MS;
      meta.version += 1;
      changed = true;
      continue;
    }
    if (meta.phase === "COUNTDOWN" && meta.phaseEndsAt > 0 && now >= meta.phaseEndsAt) {
      const boundary = meta.phaseEndsAt;
      meta.phase = "PODIUM";
      meta.phaseStartedAt = boundary;
      meta.phaseEndsAt = 0;
      meta.version += 1;
      changed = true;
      continue;
    }
    break;
  }

  return changed;
}
