export type QuizMode = "LIVE" | "SELF_PACED";

export type QuizTheme = "OBSIDIAN_GOLD" | "EXECUTIVE_IVORY";

export type AccessPolicy = "OPEN" | "WHITELIST";

export type QuestionType =
  | "MULTIPLE_CHOICE"
  | "MULTI_SELECT"
  | "TRUE_FALSE"
  | "SHORT_TEXT"
  | "POLL";

export type RoomPhase =
  | "LOBBY"
  | "COUNTDOWN"
  | "QUESTION"
  | "REVEAL"
  | "LEADERBOARD"
  | "PODIUM";

export interface QuestionOption {
  id: string; // e.g., "A", "B", "C", "D"
  text: string;
}

export interface Question {
  id: string;
  type: QuestionType;
  prompt: string;
  options: QuestionOption[]; // Empty for SHORT_TEXT
  correctOptionIds: string[]; // Used for MULTIPLE_CHOICE, MULTI_SELECT, TRUE_FALSE
  acceptedTexts?: string[]; // Used for SHORT_TEXT (case-insensitive trimmed match)
  timeLimitSec: number; // 5..180
  points: number; // 0, 1000, 2000
  explanation?: string;
}

/** Public view of a question — NEVER contains correct answers or explanations during QUESTION phase */
export interface PublicQuestion {
  id: string;
  index: number;
  type: QuestionType;
  prompt: string;
  options: QuestionOption[];
  timeLimitSec: number;
  points: number;
}

export interface QuizSettings {
  mode: QuizMode;
  theme: QuizTheme;
  accessPolicy: AccessPolicy;
  requireUnit: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showScoreImmediately: boolean; // For SELF_PACED mode
  sessionDurationMin?: number; // Global quiz session duration in minutes (default 10)
  selfPacedTotalTimeSec?: number; // Legacy optional global timer in seconds
  customPin?: string; // Optional 6-digit custom PIN set by Admin
  accessCode?: string; // Mandatory Validator Code given by Admin to visitors (auto-generated if omitted)
  whitelist: string[]; // Allowed Emails / NIPs when accessPolicy === "WHITELIST"
}

export interface QuizPackage {
  version: "1.0";
  title: string;
  subtitle?: string;
  organization: string;
  logoDataUrl?: string; // Max 150KB Base64 PNG/SVG/WebP
  settings: QuizSettings;
  questions: Question[];
}

export interface RoomMeta {
  pin: string;
  title: string;
  subtitle?: string;
  organization: string;
  logoDataUrl?: string;
  mode: QuizMode;
  theme: QuizTheme;
  accessPolicy: AccessPolicy;
  requireUnit: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showScoreImmediately: boolean;
  sessionDurationMin: number;
  selfPacedTotalTimeSec?: number;
  locked: boolean;
  phase: RoomPhase;
  version: number;
  currentQuestionIndex: number; // -1 in LOBBY
  totalQuestions: number;
  phaseStartedAt: number; // Epoch ms
  phaseEndsAt: number; // Epoch ms (0 if untimed phase)
  createdAt: number;
  hostTokenHash: string;
  accessCode: string; // Uppercase Validator Code (shown to Admin only)
  accessGrantKey: string; // HMAC digest used for Edge-cached /state?k=... gating
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  name: string;
  email: string;
  unit?: string;
  identifier?: string;
  score: number;
  correctCount: number;
  streak: number;
  avgResponseMs: number;
  totalResponseMs: number;
}

export interface QuestionRevealData {
  questionIndex: number;
  correctOptionIds: string[];
  acceptedTexts?: string[];
  explanation?: string;
  distribution: Record<string, number>;
  totalAnswered: number;
  correctCount: number;
}

/** Lightweight (<2KB) public payload cached at Vercel Edge CDN for 2,000+ participants */
export interface RoomPublicState {
  pin: string;
  accessCode?: string;
  title: string;
  subtitle?: string;
  organization: string;
  logoDataUrl?: string;
  mode: QuizMode;
  theme: QuizTheme;
  accessPolicy: AccessPolicy;
  requireUnit: boolean;
  locked: boolean;
  phase: RoomPhase;
  version: number;
  currentQuestionIndex: number;
  totalQuestions: number;
  phaseStartedAt: number;
  phaseEndsAt: number;
  serverTime: number;
  playerCount: number;
  answeredCount: number;
  /** Present during QUESTION / REVEAL in LIVE mode */
  currentQuestion?: PublicQuestion;
  /** Present during REVEAL phase */
  reveal?: QuestionRevealData;
  /** Present during LEADERBOARD / PODIUM (and LOBBY preview) */
  leaderboard?: LeaderboardEntry[];
  /** Recent lobby joiners (capped at 40 names to keep payload <2KB) */
  recentPlayers?: Array<{ id: string; name: string; unit?: string }>;
  /** All questions (stripped of answers) for SELF_PACED mode */
  selfPacedQuestions?: PublicQuestion[];
  sessionDurationMin?: number;
  selfPacedTotalTimeSec?: number;
  showScoreImmediately?: boolean;
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
}

export interface PlayerRecord {
  id: string;
  name: string;
  email: string;
  unit?: string;
  identifier?: string; // Optional NIP / Employee ID
  score: number;
  correctCount: number;
  answeredCount: number;
  streak: number;
  totalResponseMs: number;
  tabSwitches: number;
  joinedAt: number;
  kicked?: boolean;
}

export interface AnswerRecord {
  playerId: string;
  questionIndex: number;
  selectedOptionIds?: string[];
  textAnswer?: string;
  isCorrect: boolean;
  pointsEarned: number;
  responseMs: number;
  submittedAt: number;
}

export interface PlayerPersonalState {
  player: PlayerRecord;
  rank: number;
  totalPlayers: number;
  lastAnswer?: AnswerRecord;
  answeredIndices: number[];
}

export interface QuestionAnalytics {
  index: number;
  prompt: string;
  type: QuestionType;
  totalAnswered: number;
  correctCount: number;
  accuracyPercent: number;
  avgResponseMs: number;
  distribution: Record<string, number>;
}

export interface ActiveRoomSummary {
  pin: string;
  title: string;
  organization: string;
  mode: QuizMode;
  phase: RoomPhase;
  accessCode: string;
  accessGrantKey: string;
  playerCount: number;
  totalQuestions: number;
  createdAt: number;
}

export interface AdminUserPublic {
  username: string;
  displayName: string;
  role: "SUPER_ADMIN" | "ADMIN";
  createdBy: string;
  createdAt: number;
}

export interface AdminUserRecord extends AdminUserPublic {
  passwordHash: string;
}

export interface RoomExportData {
  meta: Omit<RoomMeta, "hostTokenHash" | "accessGrantKey">;
  generatedAt: number;
  leaderboard: LeaderboardEntry[];
  questionAnalytics: QuestionAnalytics[];
  players: PlayerRecord[];
  answersByQuestion: Record<number, AnswerRecord[]>;
}
