import { z } from "zod";

const DEV_FALLBACK_SECRET = "bps-quiz-local-dev-secret-do-not-use-in-production-2026";

let warnedDefaultSecret = false;

function getSigningSecret(): string {
  if (!process.env.QUIZ_SIGNING_SECRET && process.env.NODE_ENV === "production" && !warnedDefaultSecret) {
    warnedDefaultSecret = true;
    console.warn("[BPS QUIZ SECURITY] QUIZ_SIGNING_SECRET is not set in production! Set a 64-char random secret in .env.");
  }
  return process.env.QUIZ_SIGNING_SECRET || DEV_FALLBACK_SECRET;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function hmacSha256(message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(getSigningSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return toBase64Url(new Uint8Array(signature));
}

export async function sha256Hex(value: string): Promise<string> {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface SignedTokenPayload {
  role: "HOST" | "PLAYER" | "ADMIN";
  pin: string;
  sub: string; // hostId, playerId, or admin username
  iat: number;
  exp: number;
}

export async function signSessionToken(
  payload: Omit<SignedTokenPayload, "iat" | "exp">,
  ttlSeconds = 86400
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const full: SignedTokenPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(full)));
  const sig = await hmacSha256(body);
  return `${body}.${sig}`;
}

export async function verifySessionToken(token: string | null | undefined): Promise<SignedTokenPayload | null> {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;

  const expected = await hmacSha256(body);
  // Constant-time comparison
  if (sig.length !== expected.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) {
    diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  if (diff !== 0) return null;

  try {
    const json = new TextDecoder().decode(fromBase64Url(body));
    const parsed = JSON.parse(json) as SignedTokenPayload;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function generateRoomPin(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const num = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  return String(100000 + (num % 900000));
}

export function generateAccessCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Ambiguity-free characters
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `BPS-${code}`;
}

export function normalizeAccessCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export async function computeAccessGrantKey(pin: string, accessCode: string): Promise<string> {
  const sig = await hmacSha256(`grant:${pin}:${normalizeAccessCode(accessCode)}`);
  return sig.slice(0, 24);
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * PBKDF2-SHA256 password hashing (100,000 iterations + 16-byte random salt)
 * using Web Crypto API (works identically on Node VPS & Vercel Edge/Serverless).
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" },
    keyMaterial,
    256
  );
  const saltHex = Array.from(salt)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const hashHex = Array.from(new Uint8Array(derived))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `pbkdf2$${saltHex}$${hashHex}`;
}

export async function verifyPasswordHash(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "pbkdf2") return false;
  const [, saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex || saltHex.length % 2 !== 0) return false;

  const salt = new Uint8Array(saltHex.length / 2);
  for (let i = 0; i < salt.length; i++) {
    salt[i] = parseInt(saltHex.slice(i * 2, i * 2 + 2), 16);
  }

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" },
    keyMaterial,
    256
  );
  const actualHex = Array.from(new Uint8Array(derived))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return constantTimeEqual(actualHex, expectedHex);
}

export function generateId(prefix = "id"): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}_${hex}`;
}

// Lightweight profanity filter for corporate events (Indonesian + English common slurs)
const BLOCKED_WORDS = [
  "anjing",
  "bangsat",
  "kontol",
  "memek",
  "ngentot",
  "jancok",
  "goblok",
  "tolol",
  "fuck",
  "shit",
  "bitch",
  "asshole",
];

export function sanitizeDisplayName(raw: string): { ok: boolean; value: string; reason?: string } {
  const cleaned = raw.replace(/[<>]/g, "").trim().replace(/\s+/g, " ");
  if (cleaned.length < 2) {
    return { ok: false, value: cleaned, reason: "Nama minimal 2 karakter." };
  }
  if (cleaned.length > 60) {
    return { ok: false, value: cleaned.slice(0, 60), reason: "Nama maksimal 60 karakter." };
  }
  const lower = cleaned.toLowerCase();
  for (const word of BLOCKED_WORDS) {
    if (lower.includes(word)) {
      return { ok: false, value: cleaned, reason: "Nama mengandung kata yang tidak diperbolehkan." };
    }
  }
  return { ok: true, value: cleaned };
}

// Lightweight in-memory sliding-window rate limiter per runtime instance
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count++;
  return true;
}

// Zod validation schemas for API routes
export const QuestionOptionSchema = z.object({
  id: z.string().min(1).max(16),
  text: z.string().min(1).max(300),
});

export const QuestionSchema = z
  .object({
    id: z.string().min(1).max(64),
    type: z.enum(["MULTIPLE_CHOICE", "MULTI_SELECT", "TRUE_FALSE", "SHORT_TEXT", "POLL"]),
    prompt: z.string().trim().min(3, "Pertanyaan minimal 3 karakter").max(1200),
    options: z.array(QuestionOptionSchema).max(6).default([]),
    correctOptionIds: z.array(z.string()).max(6).default([]),
    acceptedTexts: z.array(z.string().trim().max(200)).max(20).optional(),
    timeLimitSec: z.number().int().min(5).max(180).default(20),
    points: z.number().int().min(0).max(5000).default(1000),
    explanation: z.string().max(1000).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.type === "SHORT_TEXT") {
      const validTexts = (q.acceptedTexts ?? []).map((t) => t.trim()).filter(Boolean);
      if (validTexts.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Soal Isian Singkat wajib memiliki minimal 1 kunci jawaban.",
          path: ["acceptedTexts"],
        });
      }
      return;
    }

    if (q.options.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Soal pilihan wajib memiliki minimal 2 opsi jawaban.",
        path: ["options"],
      });
    }

    if (q.type !== "POLL") {
      const optionIds = new Set(q.options.map((o) => o.id));
      const validCorrect = q.correctOptionIds.filter((id) => optionIds.has(id));
      if (validCorrect.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Wajib menentukan minimal 1 jawaban benar pada opsi yang tersedia.",
          path: ["correctOptionIds"],
        });
      }
    }
  });

export const QuizPackageSchema = z.object({
  version: z.literal("1.0").default("1.0"),
  title: z.string().min(2).max(120),
  subtitle: z.string().max(200).optional(),
  organization: z.string().min(1).max(100).default("BPS QUIZ"),
  logoDataUrl: z
    .string()
    .max(220_000, "Logo maksimal ~150KB (Base64)")
    .refine(
      (v) => !v || v.startsWith("data:image/png;base64,") || v.startsWith("data:image/jpeg;base64,") || v.startsWith("data:image/webp;base64,") || v.startsWith("data:image/svg+xml;base64,"),
      "Format logo harus PNG, JPEG, WebP, atau SVG Base64"
    )
    .optional(),
  settings: z.object({
    mode: z.enum(["LIVE", "SELF_PACED"]).default("SELF_PACED"),
    theme: z.enum(["OBSIDIAN_GOLD", "EXECUTIVE_IVORY"]).default("OBSIDIAN_GOLD"),
    accessPolicy: z.enum(["OPEN", "WHITELIST"]).default("OPEN"),
    requireUnit: z.boolean().default(true),
    shuffleQuestions: z.boolean().default(false),
    shuffleOptions: z.boolean().default(false),
    showScoreImmediately: z.boolean().default(true),
    sessionDurationMin: z.number().int().min(1).max(120).default(10),
    selfPacedTotalTimeSec: z.number().int().min(30).max(7200).optional(),
    customPin: z
      .string()
      .regex(/^\d{6}$/, "Custom PIN harus tepat 6 digit angka")
      .optional()
      .or(z.literal("")),
    accessCode: z.string().max(32).optional(),
    whitelist: z.array(z.string().max(100)).max(5000).default([]),
  }),
  questions: z.array(QuestionSchema).min(1).max(100),
});

export const CreateRoomBodySchema = z.object({
  quiz: QuizPackageSchema,
  hostPasscode: z.string().max(100).optional(),
});

export const JoinRoomBodySchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(60),
  email: z.string().trim().email("Format email tidak valid").max(120),
  unit: z.string().trim().max(80).optional(),
  identifier: z.string().trim().max(80).optional(),
  accessCode: z.string().max(32).optional(),
  accessGrantKey: z.string().max(64).optional(),
});

export const VerifyCodeBodySchema = z.object({
  accessCode: z.string().min(3).max(32),
});

export const SubmitAnswerBodySchema = z.object({
  questionIndex: z.number().int().min(0).max(100),
  selectedOptionIds: z.array(z.string().max(16)).max(6).optional(),
  textAnswer: z.string().max(200).optional(),
  tabSwitches: z.number().int().min(0).max(500).optional(),
  clientElapsedMs: z.number().int().min(0).max(300_000).optional(),
});

export const CreateAdminUserSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Username minimal 3 karakter")
    .max(32, "Username maksimal 32 karakter")
    .regex(/^[a-z0-9_.-]+$/, "Username hanya boleh huruf kecil, angka, titik, strip, atau underscore"),
  displayName: z.string().trim().min(2, "Nama tampilan minimal 2 karakter").max(60),
  password: z.string().min(8, "Password minimal 8 karakter").max(128),
});

export const HostActionBodySchema = z.object({
  action: z.enum([
    "START_QUIZ",
    "NEXT_PHASE",
    "JUMP_QUESTION",
    "LOCK_ROOM",
    "UNLOCK_ROOM",
    "KICK_PLAYER",
    "END_QUIZ",
    "RESTART_ROOM",
  ]),
  questionIndex: z.number().int().min(0).max(100).optional(),
  playerId: z.string().max(64).optional(),
});
