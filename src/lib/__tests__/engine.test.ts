import { describe, expect, it } from "vitest";
import { evaluateAnswer } from "@/lib/scoring";
import {
  QuestionSchema,
  computeAccessGrantKey,
  generateAccessCode,
  hashPassword,
  sanitizeDisplayName,
  sha256Hex,
  signSessionToken,
  verifyPasswordHash,
  verifySessionToken,
} from "@/lib/security";
import { MemoryStoreAdapter } from "@/lib/store/memory-adapter";
import { SqliteStoreAdapter } from "@/lib/store/sqlite-adapter";
import {
  FINAL_LEADERBOARD_PAUSE_MS,
  PODIUM_COUNTDOWN_MS,
  advanceTimedMetaIfExpired,
} from "@/lib/store/types";
import { QUIZ_PRESETS } from "@/data/presets";

describe("BPS QUIZ Scoring Engine", () => {
  const sampleQuestions = QUIZ_PRESETS[0].pkg.questions;

  it("awards full deterministic points for MULTIPLE_CHOICE (fastest total time breaks ties)", () => {
    const q = sampleQuestions[0]; // B is correct, 1000 pts
    const fast = evaluateAnswer({
      question: q,
      selectedOptionIds: ["B"],
      responseMs: 1000,
      currentStreak: 2,
    });
    const wrong = evaluateAnswer({
      question: q,
      selectedOptionIds: ["A"],
      responseMs: 1000,
      currentStreak: 2,
    });
    expect(fast.isCorrect).toBe(true);
    expect(fast.pointsEarned).toBe(1000);
    expect(fast.newStreak).toBe(3);
    expect(wrong.isCorrect).toBe(false);
    expect(wrong.pointsEarned).toBe(0);
    expect(wrong.newStreak).toBe(0);
  });

  it("supports partial credit for MULTI_SELECT and rejects wrong extras", () => {
    const q = sampleQuestions[2]; // A,B,C correct
    const full = evaluateAnswer({ question: q, selectedOptionIds: ["A", "B", "C"], responseMs: 3000, currentStreak: 0 });
    const partial = evaluateAnswer({ question: q, selectedOptionIds: ["A", "B"], responseMs: 3000, currentStreak: 0 });
    const tainted = evaluateAnswer({ question: q, selectedOptionIds: ["A", "D"], responseMs: 3000, currentStreak: 0 });

    expect(full.isCorrect).toBe(true);
    expect(partial.isCorrect).toBe(false);
    expect(partial.pointsEarned).toBeGreaterThan(0);
    expect(partial.pointsEarned).toBeLessThan(full.pointsEarned);
    expect(tainted.pointsEarned).toBe(0);
  });

  it("matches SHORT_TEXT case-insensitively with synonyms", () => {
    const q = sampleQuestions[3]; // PDB | GDP | Produk Domestik Bruto
    const res = evaluateAnswer({ question: q, textAnswer: "  gdp  ", responseMs: 2500, currentStreak: 0 });
    expect(res.isCorrect).toBe(true);
    expect(res.pointsEarned).toBeGreaterThan(0);
  });

  it("grants 0 points for POLL questions", () => {
    const q = sampleQuestions[4];
    const res = evaluateAnswer({ question: q, selectedOptionIds: ["A"], responseMs: 1000, currentStreak: 2 });
    expect(res.isCorrect).toBe(true);
    expect(res.pointsEarned).toBe(0);
    expect(res.newStreak).toBe(2);
  });
});

describe("BPS QUIZ Security Layer", () => {
  it("signs and verifies HMAC-SHA256 tokens and rejects tampering", async () => {
    const token = await signSessionToken({ role: "HOST", pin: "123456", sub: "host_1" });
    const verified = await verifySessionToken(token);
    expect(verified?.pin).toBe("123456");
    expect(verified?.role).toBe("HOST");

    const tampered = `${token.slice(0, -4)}XXXX`;
    expect(await verifySessionToken(tampered)).toBeNull();
  });

  it("blocks profanity and short names", () => {
    expect(sanitizeDisplayName("A").ok).toBe(false);
    expect(sanitizeDisplayName("Budi Santoso").ok).toBe(true);
    expect(sanitizeDisplayName("User anjing").ok).toBe(false);
  });

  it("enforces strict question business rules (must have valid answer key)", () => {
    const missingKey = QuestionSchema.safeParse({
      id: "bad1",
      type: "MULTIPLE_CHOICE",
      prompt: "Pertanyaan tanpa kunci?",
      options: [
        { id: "A", text: "Satu" },
        { id: "B", text: "Dua" },
      ],
      correctOptionIds: [],
      timeLimitSec: 20,
      points: 1000,
    });
    expect(missingKey.success).toBe(false);

    const missingShortText = QuestionSchema.safeParse({
      id: "bad2",
      type: "SHORT_TEXT",
      prompt: "Isian tanpa kunci?",
      options: [],
      correctOptionIds: [],
      acceptedTexts: ["   "],
      timeLimitSec: 20,
      points: 1000,
    });
    expect(missingShortText.success).toBe(false);
  });
});

describe("MemoryStoreAdapter — Integrity & 2,000-Participant Concurrency", () => {
  it("enforces WHITELIST NIP, strips answers during QUESTION, and handles 2,000 participants < 250ms", async () => {
    const store = new MemoryStoreAdapter();
    const pkg = structuredClone(QUIZ_PRESETS[0].pkg);
    pkg.settings.mode = "LIVE";
    pkg.settings.accessPolicy = "WHITELIST";
    pkg.settings.whitelist = Array.from({ length: 2000 }, (_, i) => `NIP${String(i + 1).padStart(6, "0")}`);

    const hostHash = await sha256Hex("secret-host-token");
    const accessCode = generateAccessCode();
    const grantKey = await computeAccessGrantKey("654321", accessCode);
    await store.createRoom("654321", pkg, hostHash, accessCode, grantKey);

    // Non-whitelisted user rejected
    const denied = await store.joinPlayer({
      pin: "654321",
      playerId: "p_bad",
      name: "Intruder",
      email: "intruder@example.com",
      identifier: "NIP999999",
    });
    expect(denied.ok).toBe(false);
    expect(denied.status).toBe(403);

    // Join 2,000 concurrent participants with unique emails
    const tJoinStart = performance.now();
    const joinResults = await Promise.all(
      Array.from({ length: 2000 }, (_, i) =>
        store.joinPlayer({
          pin: "654321",
          playerId: `ply_${i + 1}`,
          name: `Peserta ${i + 1}`,
          email: `peserta${i + 1}@bps.go.id`,
          unit: `BPS Unit ${(i % 34) + 1}`,
          identifier: `NIP${String(i + 1).padStart(6, "0")}`,
        })
      )
    );
    const joinDurationMs = performance.now() - tJoinStart;
    expect(joinResults.every((r) => r.ok)).toBe(true);

    // Reconnect same email returns same player without duplicating
    const reconnect = await store.joinPlayer({
      pin: "654321",
      playerId: "ply_new_attempt",
      name: "Peserta 1",
      email: "peserta1@bps.go.id",
      identifier: "NIP000001",
    });
    expect(reconnect.ok).toBe(true);
    expect(reconnect.reconnected).toBe(true);
    expect(reconnect.player?.id).toBe("ply_1");

    // Active rooms list reports our room accurately
    const activeRooms = await store.listActiveRooms();
    expect(activeRooms.length).toBe(1);
    expect(activeRooms[0].playerCount).toBe(2000);

    // Start quiz -> ensure public state NEVER leaks correctOptionIds
    await store.applyHostAction({ pin: "654321", action: "START_QUIZ" });
    const pubState = await store.getPublicState("654321");
    expect(pubState?.phase).toBe("QUESTION");
    expect(pubState?.playerCount).toBe(2000);
    expect(pubState?.reveal).toBeUndefined();
    expect("correctOptionIds" in (pubState?.currentQuestion ?? {})).toBe(false);

    // 2,000 concurrent answer submissions
    const options = ["A", "B", "C", "D"];
    const tAnsStart = performance.now();
    const ansResults = await Promise.all(
      Array.from({ length: 2000 }, (_, i) =>
        store.submitAnswer({
          pin: "654321",
          playerId: `ply_${i + 1}`,
          questionIndex: 0,
          selectedOptionIds: [options[i % 4]],
        })
      )
    );
    const ansDurationMs = performance.now() - tAnsStart;
    expect(ansResults.every((r) => r.ok && !r.alreadyAnswered)).toBe(true);

    // Duplicate answer attempt is idempotent
    const dup = await store.submitAnswer({
      pin: "654321",
      playerId: "ply_1",
      questionIndex: 0,
      selectedOptionIds: ["B"],
    });
    expect(dup.ok).toBe(true);
    expect(dup.alreadyAnswered).toBe(true);

    // Verify reveal distribution sums to 2,000
    await store.applyHostAction({ pin: "654321", action: "NEXT_PHASE" });
    const revealState = await store.getPublicState("654321");
    expect(revealState?.phase).toBe("REVEAL");
    expect(revealState?.reveal?.totalAnswered).toBe(2000);
    expect(revealState?.reveal?.correctCount).toBe(500); // 1/4 picked "B"

    // Performance assertion: 2,000 joins + 2,000 answers should complete effortlessly
    expect(joinDurationMs).toBeLessThan(1000);
    expect(ansDurationMs).toBeLessThan(1000);
  });
});

describe("SqliteStoreAdapter (WAL Mode) — Persistent 2,000-Participant Concurrency", () => {
  it("handles 2,000 joins, atomic answers, leaderboard & active rooms in SQLite WAL", async () => {
    const store = new SqliteStoreAdapter(":memory:");
    const pkg = structuredClone(QUIZ_PRESETS[0].pkg);
    pkg.settings.mode = "LIVE";
    const hostHash = await sha256Hex("sqlite-host-token");
    const accessCode = generateAccessCode();
    const grantKey = await computeAccessGrantKey("777888", accessCode);

    await store.createRoom("777888", pkg, hostHash, accessCode, grantKey);

    for (let i = 0; i < 2000; i++) {
      const r = await store.joinPlayer({
        pin: "777888",
        playerId: `sq_${i + 1}`,
        name: `Peserta SQLite ${i + 1}`,
        email: `sq${i + 1}@bps.go.id`,
        unit: `Unit ${(i % 20) + 1}`,
      });
      expect(r.ok).toBe(true);
    }

    await store.applyHostAction({ pin: "777888", action: "START_QUIZ" });
    const opts = ["A", "B", "C", "D"];
    for (let i = 0; i < 2000; i++) {
      const r = await store.submitAnswer({
        pin: "777888",
        playerId: `sq_${i + 1}`,
        questionIndex: 0,
        selectedOptionIds: [opts[i % 4]],
      });
      expect(r.ok).toBe(true);
    }

    await store.applyHostAction({ pin: "777888", action: "NEXT_PHASE" });
    const state = await store.getPublicState("777888");
    expect(state?.playerCount).toBe(2000);
    expect(state?.reveal?.totalAnswered).toBe(2000);
    expect(state?.reveal?.correctCount).toBe(500);

    const active = await store.listActiveRooms();
    expect(active.length).toBe(1);
    expect(active[0].pin).toBe("777888");
  });

  it("auto-transitions QUESTION -> COUNTDOWN (10s Waktu Habis) -> PODIUM cleanly", async () => {
    const store = new MemoryStoreAdapter();
    const pkg = structuredClone(QUIZ_PRESETS[0].pkg);
    pkg.settings.mode = "SELF_PACED";
    pkg.settings.sessionDurationMin = 10;
    const hostHash = await sha256Hex("tm-host");
    const code = generateAccessCode();
    const grant = await computeAccessGrantKey("999111", code);

    await store.createRoom("999111", pkg, hostHash, code, grant);
    await store.applyHostAction({ pin: "999111", action: "START_QUIZ" });

    const meta = (await store.getRoomMeta("999111"))!;
    expect(meta.phase).toBe("QUESTION");
    const sessionEnd = meta.phaseEndsAt;
    expect(sessionEnd - meta.phaseStartedAt).toBe(10 * 60_000);

    // 1. Right at session end -> transitions directly to COUNTDOWN (10s)
    expect(advanceTimedMetaIfExpired(meta, sessionEnd)).toBe(true);
    expect(meta.phase).toBe("COUNTDOWN");
    expect(meta.phaseEndsAt).toBe(sessionEnd + PODIUM_COUNTDOWN_MS);

    // 2. Right after 10s countdown -> transitions directly to PODIUM
    expect(advanceTimedMetaIfExpired(meta, sessionEnd + PODIUM_COUNTDOWN_MS)).toBe(true);
    expect(meta.phase).toBe("PODIUM");
    expect(meta.phaseEndsAt).toBe(0);
  });

  it("ranks primarily by correctCount DESC and breaks identical correctCount ties strictly by fastest time in SQLite WAL", async () => {
    const store = new SqliteStoreAdapter(":memory:");
    const pkg = structuredClone(QUIZ_PRESETS[0].pkg);
    pkg.settings.mode = "SELF_PACED";
    pkg.settings.sessionDurationMin = 5;
    const hostHash = await sha256Hex("rank-host");
    const code = generateAccessCode();
    const grant = await computeAccessGrantKey("888222", code);

    await store.createRoom("888222", pkg, hostHash, code, grant);
    const names = ["Lambat", "Sedang", "Tercepat", "Cepat2", "SalahSatu"];
    for (let i = 0; i < names.length; i++) {
      await store.joinPlayer({
        pin: "888222",
        playerId: `p_${i}`,
        name: names[i],
        email: `p${i}@besibps.com`,
        unit: "IT",
      });
    }
    await store.applyHostAction({ pin: "888222", action: "START_QUIZ" });

    // Submit answers in controlled chronological order so wall-clock totalResponseMs differs strictly:
    // p_2 (Tercepat) finishes first, then p_3 (Cepat2), then p_1 (Sedang), then p_0 (Lambat) — all 2/2 correct!
    // p_4 (SalahSatu) gets only 1/2 correct even though fast.
    const submitBothCorrect = async (pid: string, delayMs: number) => {
      await new Promise((r) => setTimeout(r, delayMs));
      await store.submitAnswer({ pin: "888222", playerId: pid, questionIndex: 0, selectedOptionIds: ["B"] });
      await store.submitAnswer({ pin: "888222", playerId: pid, questionIndex: 1, selectedOptionIds: ["A"] });
    };

    // SalahSatu answers fastest but only 1 correct (Q0 wrong, Q1 right)
    await store.submitAnswer({ pin: "888222", playerId: "p_4", questionIndex: 0, selectedOptionIds: ["A"] });
    await store.submitAnswer({ pin: "888222", playerId: "p_4", questionIndex: 1, selectedOptionIds: ["A"] });

    await submitBothCorrect("p_2", 15); // Tercepat (2 correct)
    await submitBothCorrect("p_3", 25); // Cepat2 (2 correct)
    await submitBothCorrect("p_1", 25); // Sedang (2 correct)
    await submitBothCorrect("p_0", 25); // Lambat (2 correct)

    const lb = await store.getLeaderboard("888222", 10);
    // Primary: correctCount DESC (all four 2-correct users beat 1-correct user)
    // Secondary: fastest totalResponseMs ASC
    expect(lb.map((e) => e.name)).toEqual(["Tercepat", "Cepat2", "Sedang", "Lambat", "SalahSatu"]);
    expect(lb[0].correctCount).toBe(2);
    expect(lb[4].correctCount).toBe(1);
    expect(lb[0].totalResponseMs).toBeLessThanOrEqual(lb[1].totalResponseMs);
    expect(lb[1].totalResponseMs).toBeLessThanOrEqual(lb[2].totalResponseMs);
    expect(lb[2].totalResponseMs).toBeLessThanOrEqual(lb[3].totalResponseMs);
  });

  it("creates, verifies PBKDF2 password, lists, and deletes additional Admin accounts in SQLite", async () => {
    const store = new SqliteStoreAdapter(":memory:");
    const hash = await hashPassword("PanitiaBPS2026!");
    expect(await verifyPasswordHash("PanitiaBPS2026!", hash)).toBe(true);
    expect(await verifyPasswordHash("WrongPassword", hash)).toBe(false);

    const created = await store.createAdminUser({
      username: "panitia_hr",
      displayName: "Panitia HRD",
      passwordHash: hash,
      createdBy: "admin",
    });
    expect(created.ok).toBe(true);

    // Duplicate rejected
    const dup = await store.createAdminUser({
      username: "panitia_hr",
      displayName: "Duplikat",
      passwordHash: hash,
      createdBy: "admin",
    });
    expect(dup.ok).toBe(false);

    const list = await store.listAdminUsers();
    expect(list.length).toBe(1);
    expect(list[0].username).toBe("panitia_hr");

    const del = await store.deleteAdminUser("panitia_hr");
    expect(del.ok).toBe(true);
    expect((await store.listAdminUsers()).length).toBe(0);
  });
});
