"use client";

import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Send,
  ShieldCheck,
  Trophy,
  X,
  XCircle,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxButton, LuxCard } from "@/components/LuxPrimitives";
import { useRoomSync } from "@/hooks/useRoomSync";
import { formatCountdownSec, formatDurationMs, formatStopwatchMs } from "@/lib/format";
import type { PlayerPersonalState, PublicQuestion } from "@/types/quiz";

const OPTION_ACCENTS = [
  "border-l-[#D4AF37]",
  "border-l-sky-400",
  "border-l-emerald-400",
  "border-l-violet-400",
  "border-l-rose-400",
  "border-l-teal-400",
];

function deterministicShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let seed = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    seed ^= seedStr.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  for (let i = arr.length - 1; i > 0; i--) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const j = Math.abs(seed) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function PlayRoomInner({ pin }: { pin: string }) {
  const searchParams = useSearchParams();
  const urlKey = searchParams.get("k");

  // Access Grant Key (from Visitor Gate / QR URL / localStorage)
  const [grantKey, setGrantKey] = useState<string | null>(null);
  const [grantReady, setGrantReady] = useState(false);

  // Inline Validator Gate form (if user lands on /play/[pin] directly without validating)
  const [gateCode, setGateCode] = useState("");
  const [gateLoading, setGateLoading] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  useEffect(() => {
    if (urlKey) {
      localStorage.setItem(`bps_quiz_grant_${pin}`, urlKey);
      setGrantKey(urlKey);
    } else {
      const saved = localStorage.getItem(`bps_quiz_grant_${pin}`);
      if (saved) setGrantKey(saved);
    }
    setGrantReady(true);
  }, [pin, urlKey]);

  const { state, error, accessDenied, loading, getServerNow } = useRoomSync({
    pin,
    accessGrantKey: grantKey,
    enabled: grantReady && Boolean(grantKey),
    intervalMs: 1200,
  });

  // Join form & player auth state
  const [playerToken, setPlayerToken] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState("");
  const [playerEmail, setPlayerEmail] = useState("");
  const [playerUnit, setPlayerUnit] = useState("");
  const [playerIdentifier, setPlayerIdentifier] = useState("");
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [personal, setPersonal] = useState<PlayerPersonalState | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [textAnswer, setTextAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedQuestions, setSubmittedQuestions] = useState<
    Record<number, { isCorrect?: boolean; points?: number }>
  >({});
  const [selfPacedCursor, setSelfPacedCursor] = useState(0);
  const [quickToast, setQuickToast] = useState<{ isCorrect?: boolean; points?: number } | null>(null);
  const [answerPopup, setAnswerPopup] = useState<{
    isCorrect: boolean;
    points: number;
    nextCursor: number;
  } | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [startsInMs, setStartsInMs] = useState<number>(0);
  const [elapsedQuizMs, setElapsedQuizMs] = useState<number>(0);
  const tabSwitchesRef = useRef(0);
  const questionOpenedAtRef = useRef<number>(Date.now());
  const quizStartedLocalRef = useRef<number | null>(null);
  const popupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissAnswerPopup = useCallback((nextCursor?: number) => {
    if (popupTimerRef.current) {
      clearTimeout(popupTimerRef.current);
      popupTimerRef.current = null;
    }
    setAnswerPopup((current) => {
      const target = nextCursor !== undefined ? nextCursor : current?.nextCursor ?? -1;
      if (target >= 0) {
        setSelfPacedCursor(target);
      }
      return null;
    });
  }, []);

  // Auto-dismiss popup cleanly if quiz phase ends (e.g. WAKTU HABIS / COUNTDOWN / PODIUM) or on unmount
  useEffect(() => {
    if (state?.phase && state.phase !== "QUESTION" && answerPopup) {
      if (popupTimerRef.current) {
        clearTimeout(popupTimerRef.current);
        popupTimerRef.current = null;
      }
      setAnswerPopup(null);
    }
  }, [state?.phase, answerPopup]);

  useEffect(() => {
    return () => {
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(`bps_quiz_player_${pin}`);
    if (saved) setPlayerToken(saved);
  }, [pin]);

  useEffect(() => {
    const onVisChange = () => {
      if (document.hidden && state?.mode === "SELF_PACED" && state.phase === "QUESTION") {
        tabSwitchesRef.current += 1;
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => document.removeEventListener("visibilitychange", onVisChange);
  }, [state?.mode, state?.phase]);

  const fetchPersonal = useCallback(async () => {
    if (!playerToken) return;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/me`, {
        headers: { Authorization: `Bearer ${playerToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as PlayerPersonalState;
        setPersonal(data);
        if (data.answeredIndices.length > 0) {
          setSubmittedQuestions((prev) => {
            const next = { ...prev };
            for (const idx of data.answeredIndices) {
              if (!next[idx]) next[idx] = {};
            }
            return next;
          });
        }
      } else if (res.status === 401 || res.status === 404) {
        localStorage.removeItem(`bps_quiz_player_${pin}`);
        setPlayerToken(null);
      }
    } catch {
      // Transient retry
    }
  }, [pin, playerToken]);

  useEffect(() => {
    if (!playerToken) return;
    fetchPersonal();
  }, [playerToken, state?.phase, state?.currentQuestionIndex, fetchPersonal]);

  useEffect(() => {
    setSelectedIds([]);
    setTextAnswer("");
    questionOpenedAtRef.current = Date.now();
  }, [state?.currentQuestionIndex, selfPacedCursor]);

  // Reset local participant progress cleanly whenever Host restarts the session back to LOBBY
  useEffect(() => {
    if (state?.phase === "LOBBY") {
      setSubmittedQuestions({});
      setSelfPacedCursor(0);
      setElapsedQuizMs(0);
      setQuickToast(null);
      quizStartedLocalRef.current = null;
    }
  }, [state?.phase, state?.version]);

  useEffect(() => {
    if (!state || state.phaseEndsAt <= 0) {
      setRemainingSec(0);
      setStartsInMs(0);
      return;
    }
    const tick = () => {
      const now = getServerNow();
      setStartsInMs(state.phase === "QUESTION" && state.phaseStartedAt > now ? state.phaseStartedAt - now : 0);
      setRemainingSec(Math.max(0, Math.ceil((state.phaseEndsAt - now) / 1000)));
    };
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [state, getServerNow]);

  const handleInlineVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateLoading(true);
    setGateError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/verify-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessCode: gateCode.trim().toUpperCase() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGateError(data.error || "Kode Validator tidak valid.");
        setGateLoading(false);
        return;
      }
      localStorage.setItem(`bps_quiz_grant_${pin}`, data.accessGrantKey);
      setGrantKey(data.accessGrantKey);
      setGateLoading(false);
    } catch {
      setGateError("Gagal terhubung ke server.");
      setGateLoading(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinLoading(true);
    setJoinError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: playerName,
          email: playerEmail.trim().toLowerCase(),
          unit: playerUnit || undefined,
          identifier: playerIdentifier || undefined,
          accessGrantKey: grantKey || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setJoinError(data.error || "Gagal bergabung ke ruangan.");
        setJoinLoading(false);
        return;
      }
      localStorage.setItem(`bps_quiz_player_${pin}`, data.playerToken);
      setPlayerToken(data.playerToken);
      setJoinLoading(false);
    } catch {
      setJoinError("Koneksi bermasalah. Coba lagi.");
      setJoinLoading(false);
    }
  };

  const orderedSelfPacedQuestions: PublicQuestion[] = useMemo(() => {
    if (!state?.selfPacedQuestions) return [];
    const seed = personal?.player.id || playerToken || pin;
    let list = state.shuffleQuestions
      ? deterministicShuffle(state.selfPacedQuestions, `${seed}:q`)
      : state.selfPacedQuestions;
    if (state.shuffleOptions) {
      list = list.map((q) => ({
        ...q,
        options: q.options.length > 1 ? deterministicShuffle(q.options, `${seed}:opt:${q.id}`) : q.options,
      }));
    }
    return list;
  }, [state?.selfPacedQuestions, state?.shuffleQuestions, state?.shuffleOptions, personal?.player.id, playerToken, pin]);

  const activeQuestion: PublicQuestion | undefined = useMemo(() => {
    if (!state) return undefined;
    if (state.mode === "LIVE") return state.currentQuestion;
    return orderedSelfPacedQuestions[selfPacedCursor];
  }, [state, orderedSelfPacedQuestions, selfPacedCursor]);

  const activeQuestionIndex =
    state?.mode === "LIVE" ? state.currentQuestionIndex : (activeQuestion?.index ?? selfPacedCursor);
  const hasAnsweredCurrent = activeQuestionIndex >= 0 && Boolean(submittedQuestions[activeQuestionIndex]);
  const totalAnsweredCount = Object.keys(submittedQuestions).length;
  const allSelfPacedCompleted =
    state?.mode === "SELF_PACED" &&
    state.totalQuestions > 0 &&
    totalAnsweredCount >= state.totalQuestions;
  const serverNowSnapshot = getServerNow();
  const isTimeUp =
    state?.phase === "QUESTION" &&
    state.phaseEndsAt > 0 &&
    startsInMs === 0 &&
    remainingSec === 0 &&
    serverNowSnapshot >= state.phaseEndsAt;

  // Live upward stopwatch synced to Quiz Start -> Finish (total elapsed time)
  useEffect(() => {
    if (!state || state.mode !== "SELF_PACED" || state.phase !== "QUESTION" || allSelfPacedCompleted) {
      return;
    }
    const tick = () => {
      if (state.phaseStartedAt > 0) {
        setElapsedQuizMs(Math.max(0, getServerNow() - state.phaseStartedAt));
      } else {
        if (quizStartedLocalRef.current === null) {
          quizStartedLocalRef.current = Date.now() - (personal?.player.totalResponseMs ?? 0);
        }
        setElapsedQuizMs(Math.max(0, Date.now() - quizStartedLocalRef.current));
      }
    };
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [state, allSelfPacedCompleted, getServerNow, personal?.player.totalResponseMs]);

  // On reconnect in SELF_PACED mode, automatically jump cursor to first unanswered question
  // (held back while 1-second answer feedback popup is visible)
  useEffect(() => {
    if (answerPopup) return;
    if (state?.mode !== "SELF_PACED" || orderedSelfPacedQuestions.length === 0) return;
    const currentQ = orderedSelfPacedQuestions[selfPacedCursor];
    if (currentQ && submittedQuestions[currentQ.index]) {
      const nextUnanswered = orderedSelfPacedQuestions.findIndex((q) => !submittedQuestions[q.index]);
      if (nextUnanswered >= 0 && nextUnanswered !== selfPacedCursor) {
        setSelfPacedCursor(nextUnanswered);
      }
    }
  }, [answerPopup, state?.mode, orderedSelfPacedQuestions, submittedQuestions, selfPacedCursor]);

  const submitAnswer = useCallback(
    async (overrideSelected?: string[]) => {
      if (!playerToken || !activeQuestion || submitting || hasAnsweredCurrent || isTimeUp || answerPopup) return;
      const picked = overrideSelected ?? selectedIds;
      if (activeQuestion.type === "SHORT_TEXT" && !textAnswer.trim()) return;
      if (activeQuestion.type !== "SHORT_TEXT" && picked.length === 0) return;

      setSubmitting(true);
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/answer`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${playerToken}`,
          },
          body: JSON.stringify({
            questionIndex: activeQuestionIndex,
            selectedOptionIds: activeQuestion.type === "SHORT_TEXT" ? undefined : picked,
            textAnswer: activeQuestion.type === "SHORT_TEXT" ? textAnswer.trim() : undefined,
            tabSwitches: tabSwitchesRef.current,
            clientElapsedMs: Math.max(500, Date.now() - questionOpenedAtRef.current),
          }),
        });
        const data = await res.json();
        if (res.ok) {
          const nextSubmitted = {
            ...submittedQuestions,
            [activeQuestionIndex]: {
              isCorrect: data.feedback?.isCorrect,
              points: data.feedback?.pointsEarned,
            },
          };
          setSubmittedQuestions(nextSubmitted);

          if (state?.mode === "SELF_PACED") {
            fetchPersonal();
            const nextIdx = orderedSelfPacedQuestions.findIndex((q) => !nextSubmitted[q.index]);
            if (data.feedback && typeof data.feedback.isCorrect === "boolean") {
              const isCorrect = data.feedback.isCorrect;
              const points = Number(data.feedback.pointsEarned || 0);
              if (typeof navigator !== "undefined" && "vibrate" in navigator) {
                try {
                  navigator.vibrate(isCorrect ? [20, 35, 20] : 65);
                } catch {
                  // Ignore unsupported haptic
                }
              }
              setQuickToast(null);
              if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
              setAnswerPopup({ isCorrect, points, nextCursor: nextIdx });
              popupTimerRef.current = setTimeout(() => {
                dismissAnswerPopup(nextIdx);
              }, 1000);
            } else {
              if (nextIdx >= 0) {
                setSelfPacedCursor(nextIdx);
              }
            }
          }
        }
      } finally {
        setSubmitting(false);
      }
    },
    [
      playerToken,
      activeQuestion,
      submitting,
      hasAnsweredCurrent,
      isTimeUp,
      answerPopup,
      selectedIds,
      textAnswer,
      pin,
      activeQuestionIndex,
      submittedQuestions,
      state?.mode,
      fetchPersonal,
      orderedSelfPacedQuestions,
      dismissAnswerPopup,
    ]
  );

  const handleOptionClick = (optId: string) => {
    if (!activeQuestion || hasAnsweredCurrent || submitting || startsInMs > 0 || isTimeUp || answerPopup) return;
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(15);
      } catch {
        // Ignore unsupported haptic
      }
    }
    if (activeQuestion.type === "MULTI_SELECT") {
      setSelectedIds((prev) => (prev.includes(optId) ? prev.filter((x) => x !== optId) : [...prev, optId]));
    } else {
      setSelectedIds([optId]);
      submitAnswer([optId]);
    }
  };

  const theme = state?.theme ?? "OBSIDIAN_GOLD";
  const themeAttr = theme === "EXECUTIVE_IVORY" ? "EXECUTIVE_IVORY" : undefined;

  // Gate: Require Validator Code if missing or rejected
  if (grantReady && (!grantKey || accessDenied)) {
    return (
      <main className="min-h-screen relative flex items-center justify-center p-6">
        <DynamicLuxBackground theme="OBSIDIAN_GOLD" />
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full space-y-6"
        >
          <div className="flex justify-center">
            <BrandMark organization="BPS QUIZ" subtitle="Protected Room Access" size="lg" />
          </div>
          <LuxCard variant="gold" corners className="p-8 space-y-5">
            <div className="text-center space-y-1.5">
              <div className="w-11 h-11 rounded-md bg-[#D4AF37]/10 border border-[#D4AF37]/35 flex items-center justify-center mx-auto mb-3">
                <Lock className="w-5 h-5 text-[#F3DC94]" />
              </div>
              <span className="text-[11px] font-mono-num uppercase tracking-[0.22em] text-[#D4AF37] font-bold">
                ROOM PIN {pin}
              </span>
              <h1 className="font-display text-2xl font-bold">Masukkan Kode Validator</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Sesi ini dilindungi. Masukkan Kode Validator resmi yang diberikan Admin acara Anda.
              </p>
            </div>

            <form onSubmit={handleInlineVerify} className="space-y-4">
              <div>
                <label className="block text-[11px] uppercase tracking-[0.16em] text-[var(--text-secondary)] font-semibold mb-1.5 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Kode Validator</span>
                </label>
                <input
                  type="text"
                  required
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  value={gateCode}
                  onChange={(e) => setGateCode(e.target.value.toUpperCase())}
                  placeholder="BPS-XXXXXX"
                  className="w-full lux-input text-center font-mono-num text-base sm:text-lg tracking-[0.2em] font-semibold py-3.5 px-4 uppercase"
                />
              </div>

              {gateError && (
                <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs">
                  {gateError}
                </div>
              )}

              <LuxButton type="submit" disabled={gateLoading} className="w-full py-3.5 text-xs uppercase tracking-[0.16em]">
                {gateLoading ? "Memverifikasi..." : "Buka Akses Ruangan"}
              </LuxButton>
            </form>

            <div className="text-center pt-2 border-t border-[var(--border-subtle)]">
              <Link href="/" className="text-xs text-[var(--text-secondary)] hover:text-[#F3DC94] transition">
                ← Kembali ke Dashboard
              </Link>
            </div>
          </LuxCard>
        </motion.div>
      </main>
    );
  }

  if (loading || !grantReady) {
    return (
      <main className="min-h-screen relative flex items-center justify-center p-6">
        <DynamicLuxBackground theme="OBSIDIAN_GOLD" />
        <div className="flex flex-col items-center gap-3 text-[var(--text-secondary)]">
          <Loader2 className="w-8 h-8 animate-spin text-[#D4AF37]" />
          <p className="text-xs uppercase tracking-[0.2em]">Menghubungkan ke ruangan {pin}...</p>
        </div>
      </main>
    );
  }

  if (error || !state) {
    return (
      <main className="min-h-screen relative flex items-center justify-center p-6">
        <DynamicLuxBackground theme="OBSIDIAN_GOLD" />
        <LuxCard variant="gold" corners className="p-8 max-w-md w-full text-center space-y-4">
          <AlertCircle className="w-11 h-11 text-rose-400 mx-auto" />
          <h1 className="font-display text-2xl font-bold">Ruangan Tidak Ditemukan</h1>
          <p className="text-sm text-[var(--text-secondary)]">{error || "PIN tidak valid atau sesi telah selesai."}</p>
          <Link href="/" className="inline-block">
            <LuxButton className="px-6 py-3 text-xs uppercase tracking-[0.14em]">Kembali ke Dashboard</LuxButton>
          </Link>
        </LuxCard>
      </main>
    );
  }

  // Step 1: Participant Profile Registration (after Validator Code passed)
  if (!playerToken) {
    return (
      <main data-theme={themeAttr} className="min-h-[100dvh] relative flex flex-col items-center justify-center px-4 py-6 pb-safe">
        <DynamicLuxBackground theme={theme} />
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full space-y-5"
        >
          <div className="flex justify-center">
            <BrandMark logoDataUrl={state.logoDataUrl} organization={state.organization} size="md" />
          </div>

          <LuxCard variant="gold" corners className="p-6 sm:p-8">
            <div className="text-center mb-6 space-y-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-mono-num text-[11px] font-bold tracking-widest">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>TERVERIFIKASI • PIN {state.pin}</span>
              </span>
              <h1 className="font-display text-xl font-bold">{state.title}</h1>
              {state.subtitle && <p className="text-xs text-[var(--text-secondary)]">{state.subtitle}</p>}
            </div>

            <form onSubmit={handleJoin} className="space-y-4">
              <div>
                <label className="block text-[11px] uppercase tracking-[0.15em] font-semibold text-[var(--text-secondary)] mb-1.5">
                  Nama Lengkap *
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  minLength={2}
                  maxLength={60}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full lux-input px-4 py-3 text-base"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.15em] font-semibold text-[var(--text-secondary)] mb-1.5 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Email Peserta *</span>
                </label>
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  maxLength={120}
                  value={playerEmail}
                  onChange={(e) => setPlayerEmail(e.target.value)}
                  placeholder="nama@besibps.com"
                  className="w-full lux-input px-4 py-3 text-base"
                />
                <p className="text-[10.5px] text-[var(--text-secondary)] mt-1">
                  Digunakan sebagai identitas unik &amp; pemulihan skor otomatis jika refresh.
                </p>
              </div>

              {state.requireUnit && (
                <div>
                  <label className="block text-[11px] uppercase tracking-[0.15em] font-semibold text-[var(--text-secondary)] mb-1.5">
                    Department *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={playerUnit}
                    onChange={(e) => setPlayerUnit(e.target.value)}
                    placeholder="Contoh: Departemen IT"
                    className="w-full lux-input px-4 py-3 text-base"
                  />
                </div>
              )}

              {state.accessPolicy === "WHITELIST" && (
                <div>
                  <label className="block text-[11px] uppercase tracking-[0.15em] font-semibold text-[#D4AF37] mb-1.5 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>NIP / Email Terdaftar *</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={playerIdentifier}
                    onChange={(e) => setPlayerIdentifier(e.target.value)}
                    placeholder="Masukkan NIP atau Email resmi"
                    className="w-full lux-input px-4 py-3 text-base"
                  />
                </div>
              )}

              {joinError && (
                <div className="p-3 rounded-md bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs">
                  {joinError}
                </div>
              )}

              <LuxButton
                type="submit"
                disabled={joinLoading}
                className="w-full py-3.5 text-xs uppercase tracking-[0.16em]"
              >
                {joinLoading ? "Mendaftarkan..." : "Masuk ke Arena Kuis"}
              </LuxButton>
            </form>
          </LuxCard>
        </motion.div>
      </main>
    );
  }

  const timerProgressPct =
    state.phase === "QUESTION" && activeQuestion && state.phaseEndsAt > 0
      ? Math.max(0, Math.min(100, Math.round((remainingSec / Math.max(1, activeQuestion.timeLimitSec)) * 100)))
      : 0;

  // Step 2: Live / Self-Paced Participant Arena (Mobile-First Thumb Zone)
  return (
    <main data-theme={themeAttr} className="min-h-[100dvh] relative flex flex-col">
      <DynamicLuxBackground theme={theme} />

      <header className="lux-glass sticky top-0 z-20">
        <div className="max-w-2xl mx-auto px-3.5 sm:px-4 h-14 sm:h-16 flex items-center justify-between gap-2">
          <BrandMark logoDataUrl={state.logoDataUrl} organization={state.organization} size="sm" />
          <div className="flex items-center gap-1.5 sm:gap-2 text-xs shrink-0">
            {personal && (
              <>
                <span className="px-2.5 py-1 rounded-sm bg-[#D4AF37]/15 border border-[#D4AF37]/30 text-[#F3DC94] font-mono-num font-bold">
                  {personal.player.score.toLocaleString("id-ID")} pts
                </span>
                {state.phase === "PODIUM" && (
                  <span className="px-2 py-1 rounded-sm border border-[var(--border-subtle)] font-mono-num font-semibold">
                    #{personal.rank}
                  </span>
                )}
              </>
            )}
          </div>
        </div>
        {/* Mobile Sticky Visual Progress / Countdown Bar */}
        {state.phase === "QUESTION" && state.mode === "LIVE" && state.phaseEndsAt > 0 && startsInMs === 0 && (
          <div className="w-full h-1 bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                remainingSec <= 5 ? "bg-rose-500" : "lux-gold-gradient"
              }`}
              style={{ width: `${timerProgressPct}%` }}
            />
          </div>
        )}
        {state.phase === "QUESTION" && state.mode === "SELF_PACED" && state.totalQuestions > 0 && (
          <div className="w-full h-1 bg-white/10 overflow-hidden">
            <div
              className="h-full lux-gold-gradient transition-all duration-300"
              style={{ width: `${Math.min(100, Math.round((totalAnsweredCount / state.totalQuestions) * 100))}%` }}
            />
          </div>
        )}
      </header>

      <section className="flex-1 max-w-2xl w-full mx-auto px-3.5 sm:px-4 py-4 sm:py-6 pb-safe flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {/* PHASE: LOBBY */}
          {state.phase === "LOBBY" && (
            <motion.div
              key="lobby"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -16 }}
            >
              <LuxCard variant="gold" corners className="p-9 text-center space-y-5">
                <div className="w-16 h-16 rounded-md lux-gold-gradient mx-auto flex items-center justify-center animate-lux-glow">
                  <CheckCircle2 className="w-8 h-8 text-[#06080D]" />
                </div>
                <div>
                  <span className="text-[10.5px] uppercase tracking-[0.24em] text-[#D4AF37] font-semibold">
                    Standby Arena
                  </span>
                  <h1 className="font-display text-2xl font-bold mt-1">Anda Sudah Terdaftar</h1>
                  <p className="text-sm text-[var(--text-secondary)] mt-1">
                    {personal?.player.name || playerName}
                    {personal?.player.unit ? ` • ${personal.player.unit}` : ""}
                  </p>
                </div>
                <div className="p-4 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">{state.title}</p>
                  <p>
                    Menunggu Host memulai sesi... (
                    <span className="font-mono-num text-[#F3DC94]">
                      {state.playerCount.toLocaleString("id-ID")}
                    </span>{" "}
                    peserta terhubung)
                  </p>
                </div>
              </LuxCard>
            </motion.div>
          )}

          {/* PHASE: QUESTION — SELF_PACED COMPLETED (LOCKED, NO PREMATURE WINNER!) */}
          {state.phase === "QUESTION" && allSelfPacedCompleted && !answerPopup && (
            <motion.div
              key="self-paced-done"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
            >
              <LuxCard variant="gold" corners className="p-8 text-center space-y-6">
                <div className="w-16 h-16 rounded-xl lux-gold-gradient mx-auto flex items-center justify-center shadow-lg">
                  <Lock className="w-8 h-8 text-[#06080D]" />
                </div>
                <div className="space-y-2">
                  <span className="inline-block text-[10.5px] uppercase tracking-[0.22em] text-emerald-400 font-semibold">
                    Seluruh Soal Selesai
                  </span>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold">
                    Jawaban Sudah Dikunci
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                    Silakan pantau <strong className="text-[#F3DC94]">Layar Panggung</strong> untuk
                    mengetahui pemenang resmi setelah waktu sesi berakhir.
                  </p>
                </div>

                {state.phaseEndsAt > 0 && remainingSec > 0 && (
                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white/[0.05] border border-[var(--border-subtle)] text-xs font-mono-num text-[var(--text-secondary)]">
                    <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Sisa Waktu Sesi:</span>
                    <strong className="text-[#F3DC94] text-sm">{formatCountdownSec(remainingSec)}</strong>
                  </div>
                )}

                {personal && (
                  <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
                    <div className="p-3.5 rounded-lg bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                        Skor Anda
                      </div>
                      <div className="font-mono-num text-xl font-bold text-[#F3DC94] mt-1">
                        {personal.player.score.toLocaleString("id-ID")}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                        Benar
                      </div>
                      <div className="font-mono-num text-xl font-bold text-emerald-400 mt-1">
                        {personal.player.correctCount}/{state.totalQuestions}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                        Waktu
                      </div>
                      <div className="font-mono-num text-base font-bold text-sky-300 mt-1.5">
                        {formatDurationMs(personal.player.totalResponseMs)}
                      </div>
                    </div>
                  </div>
                )}
              </LuxCard>
            </motion.div>
          )}

          {/* PHASE: QUESTION */}
          {state.phase === "QUESTION" && activeQuestion && (!allSelfPacedCompleted || Boolean(answerPopup)) && (
            <motion.div
              key={`q-${activeQuestionIndex}`}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -18 }}
              transition={{ duration: 0.25 }}
              className="space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-mono-num font-bold tracking-[0.18em] text-[var(--text-secondary)]">
                  SOAL {state.mode === "SELF_PACED" ? selfPacedCursor + 1 : activeQuestionIndex + 1} /{" "}
                  {state.totalQuestions}
                </span>
                {quickToast ? (
                  <span
                    className={`px-3 py-1 rounded-sm font-mono-num text-xs font-bold border ${
                      quickToast.isCorrect
                        ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300"
                        : "bg-amber-500/15 border-amber-500/35 text-amber-300"
                    }`}
                  >
                    {quickToast.isCorrect ? `✓ Benar +${quickToast.points ?? 0} pts` : "Jawaban Tersimpan →"}
                  </span>
                ) : state.mode === "SELF_PACED" ? (
                  <div className="flex items-center gap-2">
                    {state.phaseEndsAt > 0 && (
                      <div
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-sm font-mono-num text-xs font-bold border ${
                          remainingSec <= 60
                            ? "bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse"
                            : "bg-[#D4AF37]/15 border-[#D4AF37]/35 text-[#F3DC94]"
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>{formatCountdownSec(remainingSec)}</span>
                      </div>
                    )}
                    <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-white/[0.05] border border-[var(--border-subtle)] text-[var(--text-secondary)] font-mono-num text-[11px] font-semibold">
                      <span>{formatStopwatchMs(elapsedQuizMs)}</span>
                    </div>
                  </div>
                ) : (
                  state.phaseEndsAt > 0 && (
                    <div
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm font-mono-num text-sm font-bold border ${
                        remainingSec <= 5
                          ? "bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse"
                          : "bg-[#D4AF37]/15 border-[#D4AF37]/35 text-[#F3DC94]"
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>{remainingSec}s</span>
                    </div>
                  )
                )}
              </div>

              {startsInMs > 0 ? (
                <LuxCard variant="gold" corners className="p-12 text-center space-y-3">
                  <p className="text-[11px] uppercase tracking-[0.26em] text-[#D4AF37] font-semibold">Bersiap</p>
                  <motion.div
                    key={Math.ceil(startsInMs / 1000)}
                    initial={{ scale: 1.4, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="font-mono-num text-6xl font-extrabold lux-gold-text"
                  >
                    {Math.ceil(startsInMs / 1000)}
                  </motion.div>
                  <p className="text-xs text-[var(--text-secondary)]">Sinkronisasi serentak seluruh peserta...</p>
                </LuxCard>
              ) : (
                <>
                  <LuxCard variant="gold" corners className="p-6 sm:p-7">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-[10.5px] uppercase tracking-[0.2em] font-semibold text-[#D4AF37]">
                        {activeQuestion.type === "MULTI_SELECT"
                          ? "Pilih Semua yang Benar"
                          : activeQuestion.type === "SHORT_TEXT"
                            ? "Isian Singkat"
                            : activeQuestion.type === "POLL"
                              ? "Polling Audiens"
                              : activeQuestion.type === "TRUE_FALSE"
                                ? "Benar atau Salah"
                                : "Pilihan Ganda"}
                      </span>
                      <span className="text-[11px] font-mono-num text-[var(--text-secondary)]">
                        {activeQuestion.points > 0 ? `${activeQuestion.points} PTS` : "POLL"}
                      </span>
                    </div>
                    <h2 className="font-display text-lg sm:text-xl font-bold leading-snug whitespace-pre-line">
                      {activeQuestion.prompt}
                    </h2>
                  </LuxCard>

                  {hasAnsweredCurrent ? (
                    <LuxCard className="p-8 text-center space-y-3">
                      <CheckCircle2 className="w-11 h-11 text-emerald-400 mx-auto" />
                      <h3 className="font-display text-lg font-bold">Jawaban Terkunci</h3>
                      {state.mode === "LIVE" ? (
                        <p className="text-xs text-[var(--text-secondary)]">
                          Menunggu waktu berakhir &amp; pembahasan Host...
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {submittedQuestions[activeQuestionIndex]?.points !== undefined && (
                            <p className="text-sm font-mono-num font-bold text-[#F3DC94]">
                              +{submittedQuestions[activeQuestionIndex].points} poin
                            </p>
                          )}
                          {selfPacedCursor + 1 < state.totalQuestions ? (
                            <LuxButton
                              type="button"
                              onClick={() => setSelfPacedCursor((c) => c + 1)}
                              className="px-6 py-3 text-xs uppercase tracking-[0.14em]"
                            >
                              Soal Berikutnya →
                            </LuxButton>
                          ) : (
                            <p className="text-sm text-emerald-400 font-semibold">
                              Seluruh soal selesai! Peringkat Anda: #{personal?.rank ?? "-"}
                            </p>
                          )}
                        </div>
                      )}
                    </LuxCard>
                  ) : isTimeUp ? (
                    <LuxCard className="p-8 text-center space-y-3 border-amber-500/40">
                      <Clock className="w-11 h-11 text-amber-400 mx-auto" />
                      <h3 className="font-display text-lg font-bold text-amber-300">Waktu Menjawab Habis</h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Menunggu Host membuka pembahasan &amp; hasil skor...
                      </p>
                    </LuxCard>
                  ) : activeQuestion.type === "SHORT_TEXT" ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitAnswer();
                      }}
                      className="space-y-3"
                    >
                      <input
                        type="text"
                        value={textAnswer}
                        onChange={(e) => setTextAnswer(e.target.value)}
                        placeholder="Ketik jawaban singkat Anda..."
                        className="w-full lux-input px-5 py-4 text-base"
                      />
                      <LuxButton
                        type="submit"
                        disabled={submitting || !textAnswer.trim()}
                        className="w-full py-3.5 text-xs uppercase tracking-[0.16em]"
                      >
                        <Send className="w-4 h-4" />
                        <span>{submitting ? "Mengirim..." : "Kirim Jawaban"}</span>
                      </LuxButton>
                    </form>
                  ) : (
                    <div className="space-y-3">
                      <div className="grid gap-2.5">
                        {activeQuestion.options.map((opt, idx) => {
                          const isSelected = selectedIds.includes(opt.id);
                          return (
                            <motion.button
                              key={opt.id}
                              type="button"
                              disabled={submitting}
                              whileTap={{ scale: 0.975 }}
                              onClick={() => handleOptionClick(opt.id)}
                              className={`w-full min-h-[60px] text-left p-4 rounded-md border border-l-[3px] transition flex items-center gap-3.5 cursor-pointer active:brightness-110 ${
                                isSelected
                                  ? "border-[#D4AF37] border-l-[#D4AF37] bg-[#D4AF37]/15 shadow-[0_0_24px_-10px_rgba(212,175,55,0.5)]"
                                  : `border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 hover:border-[#D4AF37]/60 ${
                                      OPTION_ACCENTS[idx % OPTION_ACCENTS.length]
                                    }`
                              }`}
                            >
                              <span
                                className={`w-10 h-10 rounded-sm font-mono-num font-bold text-sm flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? "bg-[#D4AF37] text-[#06080D]"
                                    : "bg-white/[0.08] text-[var(--text-primary)]"
                                }`}
                              >
                                {opt.id}
                              </span>
                              <span className="font-medium text-[15px] sm:text-base leading-snug">{opt.text}</span>
                            </motion.button>
                          );
                        })}
                      </div>

                      {activeQuestion.type === "MULTI_SELECT" && (
                        <div className="sticky bottom-3 pt-1">
                          <LuxButton
                            type="button"
                            disabled={submitting || selectedIds.length === 0}
                            onClick={() => submitAnswer()}
                            className="w-full min-h-[52px] py-3.5 text-xs uppercase tracking-[0.16em]"
                          >
                            {submitting ? "Mengirim..." : `Kirim ${selectedIds.length} Pilihan`}
                          </LuxButton>
                        </div>
                      )}
                    </div>
                  )}

                  {state.mode === "SELF_PACED" && orderedSelfPacedQuestions.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-2 justify-center">
                      {orderedSelfPacedQuestions.map((q, idx) => (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setSelfPacedCursor(idx)}
                          className={`w-9 h-9 rounded-sm font-mono-num text-xs font-bold border transition cursor-pointer ${
                            idx === selfPacedCursor
                              ? "border-[#D4AF37] bg-[#D4AF37] text-[#06080D]"
                              : submittedQuestions[q.index]
                                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                          }`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </motion.div>
          )}

          {/* PHASE: REVEAL */}
          {state.phase === "REVEAL" && state.reveal && (
            <motion.div
              key="reveal"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
            >
              <LuxCard variant="gold" corners className="p-8 text-center space-y-5">
                {personal?.lastAnswer ? (
                  personal.lastAnswer.isCorrect ? (
                    <>
                      <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
                      <div>
                        <h2 className="font-display text-2xl font-bold text-emerald-400">Jawaban Benar</h2>
                        <p className="font-mono-num text-2xl font-bold text-[#F3DC94] mt-1">
                          +{personal.lastAnswer.pointsEarned.toLocaleString("id-ID")} pts
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-14 h-14 text-rose-400 mx-auto" />
                      <div>
                        <h2 className="font-display text-2xl font-bold text-rose-400">Kurang Tepat</h2>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">Fokus pada soal berikutnya!</p>
                      </div>
                    </>
                  )
                ) : (
                  <>
                    <Clock className="w-12 h-12 text-amber-400 mx-auto" />
                    <h2 className="font-display text-xl font-bold">Waktu Habis</h2>
                  </>
                )}

                <div className="p-4 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] text-left space-y-1.5">
                  <div className="text-[10.5px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
                    Kunci Jawaban
                  </div>
                  <div className="font-display font-bold text-sm">
                    {state.reveal.correctOptionIds.length > 0
                      ? state.reveal.correctOptionIds.join(", ")
                      : state.reveal.acceptedTexts?.join(" / ") || "Polling"}
                  </div>
                  {state.reveal.explanation && (
                    <p className="text-xs text-[var(--text-secondary)] pt-1">{state.reveal.explanation}</p>
                  )}
                </div>

                {personal && personal.player.streak >= 2 && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-semibold">
                    <Flame className="w-3.5 h-3.5" />
                    <span>Streak {personal.player.streak}x Beruntun</span>
                  </div>
                )}
              </LuxCard>
            </motion.div>
          )}

          {/* PHASE: COUNTDOWN (WAKTU HABIS! ALERT + 10 -> 1 COUNTDOWN) */}
          {state.phase === "COUNTDOWN" && (
            <motion.div
              key="play-waktu-habis-countdown"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
            >
              <LuxCard variant="gold" corners className="p-8 text-center space-y-5">
                <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-sm bg-rose-500/20 border border-rose-500/50 text-rose-300 text-xs font-extrabold uppercase tracking-[0.22em] animate-pulse">
                  <Lock className="w-3.5 h-3.5" />
                  <span>WAKTU HABIS!</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Waktu pengerjaan kuis telah berakhir &amp; seluruh jawaban telah terkunci. Menuju pengumuman Podium Juara:
                </p>
                <motion.div
                  key={remainingSec}
                  initial={{ scale: 1.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="font-mono-num text-7xl font-extrabold lux-gold-text py-2"
                >
                  {Math.max(1, remainingSec)}
                </motion.div>
                {personal && (
                  <div className="text-xs font-mono-num text-[var(--text-secondary)] pt-2 border-t border-[var(--border-subtle)]">
                    Hasil Anda:{" "}
                    <strong className="text-emerald-400">
                      {personal.player.correctCount}/{state.totalQuestions} Benar
                    </strong>{" "}
                    • <strong className="text-sky-300">{formatDurationMs(personal.player.totalResponseMs)}</strong>
                  </div>
                )}
              </LuxCard>
            </motion.div>
          )}

          {/* PHASE: LEADERBOARD / PODIUM (LOCKED!) */}
          {(state.phase === "LEADERBOARD" || state.phase === "PODIUM") && (
            <motion.div
              key={`board-${state.phase}`}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <LuxCard variant="gold" corners className="p-8 text-center space-y-6">
                <div className="w-16 h-16 rounded-md lux-gold-gradient mx-auto flex items-center justify-center">
                  {state.phase === "PODIUM" ? (
                    <Crown className="w-8 h-8 text-[#06080D]" />
                  ) : (
                    <Trophy className="w-8 h-8 text-[#06080D]" />
                  )}
                </div>
                <div>
                  <span className="text-[11px] uppercase tracking-[0.24em] text-[#D4AF37] font-semibold">
                    {state.phase === "PODIUM" ? "Hasil Akhir" : "Waktu Habis • Klasemen Akhir"}
                  </span>
                  <h2 className="font-display text-4xl font-extrabold mt-1">
                    Peringkat #{personal?.rank ?? "-"}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)] mt-1">
                    dari {personal?.totalPlayers.toLocaleString("id-ID") ?? state.playerCount} peserta
                  </p>
                  {state.phase === "LEADERBOARD" && remainingSec > 0 && (
                    <p className="text-xs font-mono-num text-[#F3DC94] mt-2">
                      Hitung mundur podium dimulai dalam {formatCountdownSec(remainingSec)}
                    </p>
                  )}
                </div>

                {personal && (
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="p-3.5 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                        Skor
                      </div>
                      <div className="font-mono-num text-xl font-bold text-[#F3DC94] mt-1">
                        {personal.player.score.toLocaleString("id-ID")}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                        Benar
                      </div>
                      <div className="font-mono-num text-xl font-bold text-emerald-400 mt-1">
                        {personal.player.correctCount}/{state.totalQuestions}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                        Waktu
                      </div>
                      <div className="font-mono-num text-base font-bold text-sky-300 mt-1.5">
                        {formatDurationMs(personal.player.totalResponseMs)}
                      </div>
                    </div>
                  </div>
                )}

                {state.phase === "PODIUM" && state.leaderboard && state.leaderboard.length > 0 && (
                  <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5 text-left">
                    <div className="text-[10.5px] uppercase tracking-[0.22em] text-[#D4AF37] font-semibold text-center">
                      Top 3 Pemenang
                    </div>
                    {state.leaderboard.slice(0, 3).map((w) => (
                      <div
                        key={w.playerId}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border text-xs ${
                          w.rank === 1
                            ? "border-[#D4AF37]/60 bg-[#D4AF37]/10"
                            : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono-num font-bold text-[#F3DC94]">#{w.rank}</span>
                          <div className="truncate">
                            <div className="font-bold truncate">{w.name}</div>
                            {w.unit && <div className="text-[10px] text-[var(--text-secondary)] truncate">{w.unit}</div>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono-num">
                          <span className="text-[10px] text-emerald-400">
                            {w.correctCount}/{state.totalQuestions}
                          </span>
                          <span className="text-[10px] text-sky-300">{formatDurationMs(w.totalResponseMs)}</span>
                          <span className="font-bold text-[#F3DC94]">{w.score.toLocaleString("id-ID")}</span>
                        </div>
                      </div>
                    ))}

                    {state.leaderboard.length > 3 && (
                      <div className="pt-2 space-y-1.5">
                        <div className="text-[10px] uppercase tracking-[0.2em] text-[var(--text-secondary)] font-semibold text-center">
                          Peringkat 4 – {Math.min(10, state.leaderboard.length)}
                        </div>
                        {state.leaderboard.slice(3, 10).map((w) => (
                          <div
                            key={w.playerId}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/40 text-[11px]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono-num font-bold text-[var(--text-secondary)]">#{w.rank}</span>
                              <div className="truncate font-medium">{w.name}</div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 font-mono-num">
                              <span className="text-[10px] text-emerald-400">
                                {w.correctCount}/{state.totalQuestions}
                              </span>
                              <span className="text-[10px] text-sky-300">{formatDurationMs(w.totalResponseMs)}</span>
                              <span className="font-bold text-[#F3DC94]">{w.score.toLocaleString("id-ID")}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {state.phase === "PODIUM" && (
                  <Link href="/" className="inline-block">
                    <LuxButton variant="outline" className="px-6 py-3 text-xs uppercase tracking-[0.14em]">
                      Kembali ke Dashboard
                    </LuxButton>
                  </Link>
                )}
              </LuxCard>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* 1-SECOND AUTO-CLOSE (OR MANUAL CLOSE) ANSWER FEEDBACK POPUP ALERT */}
      <AnimatePresence>
        {answerPopup && (
          <motion.div
            key="answer-feedback-popup"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.88, opacity: 0, y: 12 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0 }}
              transition={{ type: "spring", stiffness: 360, damping: 26 }}
              className="w-full max-w-xs sm:max-w-sm"
            >
              <LuxCard
                variant={answerPopup.isCorrect ? "gold" : "default"}
                className={`p-6 text-center relative overflow-hidden border ${
                  answerPopup.isCorrect
                    ? "border-emerald-400/55 shadow-[0_20px_60px_-15px_rgba(16,185,129,0.45)]"
                    : "border-rose-500/55 shadow-[0_20px_60px_-15px_rgba(244,63,94,0.4)]"
                }`}
              >
                {/* Manual Close Icon */}
                <button
                  type="button"
                  onClick={() => dismissAnswerPopup(answerPopup.nextCursor)}
                  aria-label="Tutup popup"
                  className="absolute top-3 right-3 p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>

                {/* Status Icon */}
                <div
                  className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center ${
                    answerPopup.isCorrect
                      ? "bg-emerald-500/20 border border-emerald-400/45 text-emerald-400"
                      : "bg-rose-500/20 border border-rose-400/45 text-rose-400"
                  }`}
                >
                  {answerPopup.isCorrect ? (
                    <CheckCircle2 className="w-9 h-9" />
                  ) : (
                    <XCircle className="w-9 h-9" />
                  )}
                </div>

                {/* Title & Points */}
                <div className="mt-4 space-y-1.5">
                  <h3
                    className={`font-display text-2xl font-extrabold tracking-tight ${
                      answerPopup.isCorrect ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {answerPopup.isCorrect ? "Jawaban Benar!" : "Jawaban Salah"}
                  </h3>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.06] border border-[var(--border-subtle)] text-xs font-mono-num font-bold">
                    <span className={answerPopup.isCorrect ? "text-[#F3DC94]" : "text-[var(--text-secondary)]"}>
                      {answerPopup.isCorrect
                        ? `+${answerPopup.points.toLocaleString("id-ID")} poin`
                        : "0 poin"}
                    </span>
                  </div>
                </div>

                {/* Manual Close / Next Button */}
                <div className="mt-5">
                  <LuxButton
                    type="button"
                    variant={answerPopup.isCorrect ? "gold" : "outline"}
                    onClick={() => dismissAnswerPopup(answerPopup.nextCursor)}
                    className="w-full py-2.5 text-xs font-bold uppercase tracking-[0.14em]"
                  >
                    <span>{answerPopup.nextCursor >= 0 ? "Lanjut" : "Tutup"}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </LuxButton>
                </div>

                {/* 1-Second Auto-Close Progress Bar */}
                <div className="absolute bottom-0 inset-x-0 h-1 bg-white/10">
                  <motion.div
                    initial={{ width: "100%" }}
                    animate={{ width: "0%" }}
                    transition={{ duration: 1, ease: "linear" }}
                    className={`h-full ${answerPopup.isCorrect ? "bg-emerald-400" : "bg-rose-500"}`}
                  />
                </div>
              </LuxCard>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

export default function PlayRoomPage({ params }: { params: Promise<{ pin: string }> }) {
  const { pin } = use(params);
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#06080D]" />}>
      <PlayRoomInner pin={pin} />
    </Suspense>
  );
}
