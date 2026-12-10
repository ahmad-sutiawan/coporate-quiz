import type {
  ActiveRoomSummary,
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

export const ROOM_TTL_SECONDS = 60 * 60 * 24; // 24 hours ephemeral TTL
export const START_SYNC_BUFFER_MS = 1500; // Synchronized start buffer for 2,000+ participants
export const LATE_GRACE_PERIOD_MS = 2000; // Network grace window for answer submission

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
  getHostPlayers(pin: string): Promise<PlayerRecord[]>;
  getQuestionsForHost(pin: string): Promise<Question[] | null>;
  listActiveRooms(): Promise<ActiveRoomSummary[]>;
  exportFullSession(pin: string): Promise<RoomExportData | null>;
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
