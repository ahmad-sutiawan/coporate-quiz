"use client";

import { Suspense, use, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Clock, Crown, Flame, Lock, Music, Trophy, Users, Volume2, VolumeX } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxCard } from "@/components/LuxPrimitives";
import { useRoomSync } from "@/hooks/useRoomSync";
import { formatDurationMs } from "@/lib/format";
import { soundEngine } from "@/lib/sound";

const BAR_COLORS = [
  "bg-[#D4AF37]",
  "bg-sky-400",
  "bg-emerald-400",
  "bg-violet-400",
  "bg-rose-400",
  "bg-teal-400",
];

function StageViewInner({ pin }: { pin: string }) {
  const searchParams = useSearchParams();
  const grantKey = searchParams.get("k");

  const { state, loading, error, accessDenied, getServerNow } = useRoomSync({
    pin,
    accessGrantKey: grantKey,
    enabled: Boolean(grantKey),
    intervalMs: 1000,
  });
  const [joinUrl, setJoinUrl] = useState("");
  const [remainingSec, setRemainingSec] = useState(0);
  const [muted, setMuted] = useState(false);
  const [musicRemainingSec, setMusicRemainingSec] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const prevPhaseRef = useRef<string | null>(null);
  const lastTickSecRef = useRef<number>(-1);
  const musicIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const confettiIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (grantKey) {
      setJoinUrl(`${window.location.origin}/play/${pin}?k=${encodeURIComponent(grantKey)}`);
    } else {
      setJoinUrl(`${window.location.origin}/play/${pin}`);
    }
  }, [pin, grantKey]);

  const startTwoMinuteBacksound = () => {
    soundEngine.startPodiumBacksound(120, () => {
      setMusicRemainingSec(0);
      if (musicIntervalRef.current) {
        clearInterval(musicIntervalRef.current);
        musicIntervalRef.current = null;
      }
    }).then((res) => {
      if (res.blocked) {
        setAudioBlocked(true);
        return;
      }
      setAudioBlocked(false);
      setMusicRemainingSec(120);
      if (musicIntervalRef.current) clearInterval(musicIntervalRef.current);
      musicIntervalRef.current = setInterval(() => {
        setMusicRemainingSec((prev) => {
          if (prev <= 1) {
            if (musicIntervalRef.current) clearInterval(musicIntervalRef.current);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    });
  };

  // Pre-unlock audio on any first interaction on the Stage tab (and auto-start if blocked on PODIUM)
  useEffect(() => {
    const onFirstGesture = () => {
      soundEngine.unlock();
      if (state?.phase === "PODIUM" && audioBlocked) {
        startTwoMinuteBacksound();
      }
    };
    window.addEventListener("pointerdown", onFirstGesture, { passive: true });
    window.addEventListener("keydown", onFirstGesture, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
  }, [state?.phase, audioBlocked]);

  useEffect(() => {
    return () => {
      soundEngine.stopPodiumBacksound();
      if (musicIntervalRef.current) clearInterval(musicIntervalRef.current);
      if (confettiIntervalRef.current) clearInterval(confettiIntervalRef.current);
    };
  }, []);

  const toggleMute = () => {
    const nextMuted = !muted;
    soundEngine.setMuted(nextMuted);
    setMuted(nextMuted);
  };

  useEffect(() => {
    if (!state) return;
    const phaseKey = `${state.phase}:${state.currentQuestionIndex}`;
    if (prevPhaseRef.current !== phaseKey) {
      prevPhaseRef.current = phaseKey;
      if (state.phase === "LOBBY" || state.phase === "QUESTION") {
        soundEngine.stopPodiumBacksound();
        setMusicRemainingSec(0);
        if (confettiIntervalRef.current) {
          clearInterval(confettiIntervalRef.current);
          confettiIntervalRef.current = null;
        }
        if (state.phase === "QUESTION") {
          soundEngine.questionStart();
        }
      } else if (state.phase === "REVEAL") {
        soundEngine.reveal();
      } else if (state.phase === "PODIUM") {
        // Play 2-minute (120s) celebratory corporate award backsound
        startTwoMinuteBacksound();

        const firePoppers = (wave: number) => {
          confetti({
            particleCount: 55,
            angle: 60,
            spread: 58,
            origin: { x: 0.04, y: 0.76 },
            colors: ["#D4AF37", "#F3DC94", "#FFFFFF"],
          });
          confetti({
            particleCount: 55,
            angle: 120,
            spread: 58,
            origin: { x: 0.96, y: 0.76 },
            colors: ["#D4AF37", "#F3DC94", "#38BDF8"],
          });
          if (wave % 2 === 1) {
            setTimeout(() => {
              confetti({
                particleCount: 95,
                spread: 95,
                origin: { x: 0.5, y: 0.42 },
                colors: ["#D4AF37", "#F7E4A3", "#FFFFFF", "#38BDF8"],
              });
            }, 600);
          }
        };

        // Initial grand burst + repeating party poppers every 3.2s during PODIUM
        let wave = 0;
        firePoppers(wave++);
        setTimeout(() => firePoppers(wave++), 1500);
        if (confettiIntervalRef.current) clearInterval(confettiIntervalRef.current);
        confettiIntervalRef.current = setInterval(() => {
          firePoppers(wave++);
        }, 3200);
      }
    }
  }, [state]);

  useEffect(() => {
    if (!state || state.phase !== "QUESTION" || state.phaseEndsAt <= 0) {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.ceil((state.phaseEndsAt - getServerNow()) / 1000));
      setRemainingSec(diff);
      if (diff > 0 && diff <= 5 && diff !== lastTickSecRef.current) {
        lastTickSecRef.current = diff;
        soundEngine.tick(diff <= 3);
      }
    };
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [state, getServerNow]);

  if (!grantKey || accessDenied) {
    return (
      <main className="min-h-screen relative flex items-center justify-center p-8">
        <DynamicLuxBackground theme="OBSIDIAN_GOLD" intensity="stage" />
        <LuxCard variant="gold" corners className="p-10 max-w-md text-center space-y-4">
          <Lock className="w-10 h-10 text-[#D4AF37] mx-auto" />
          <h1 className="font-display text-2xl font-bold">Layar Panggung Terlindungi</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Buka Layar Panggung 16:9 melalui tombol resmi di <strong>Host Controller Admin</strong> agar terotentikasi.
          </p>
        </LuxCard>
      </main>
    );
  }

  if (loading || !state) {
    return (
      <main className="min-h-screen relative flex items-center justify-center text-lg text-[var(--text-secondary)]">
        <DynamicLuxBackground theme="OBSIDIAN_GOLD" intensity="stage" />
        {error || `Menyiapkan Layar Panggung BPS QUIZ (${pin})...`}
      </main>
    );
  }

  const themeAttr = state.theme === "EXECUTIVE_IVORY" ? "EXECUTIVE_IVORY" : undefined;

  return (
    <main data-theme={themeAttr} className="min-h-screen relative flex flex-col justify-between p-6 lg:p-10">
      <DynamicLuxBackground theme={state.theme} intensity="stage" />

      {/* Stage Header */}
      <header className="flex items-center justify-between gap-4">
        <BrandMark logoDataUrl={state.logoDataUrl} organization={state.organization} size="lg" />

        <div className="flex items-center gap-3">
          {state.phase === "PODIUM" && (audioBlocked || musicRemainingSec > 0) && (
            <button
              type="button"
              onClick={audioBlocked ? startTwoMinuteBacksound : toggleMute}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                audioBlocked
                  ? "lux-gold-gradient text-[#06080D] animate-pulse"
                  : "lux-card border-[#D4AF37]/40 text-[#F3DC94]"
              }`}
            >
              <Music className="w-4 h-4" />
              <span>
                {audioBlocked
                  ? "Putar Backsound Podium (2:00)"
                  : muted
                    ? "Backsound Dimatikan"
                    : `Backsound ${String(Math.floor(musicRemainingSec / 60)).padStart(2, "0")}:${String(
                        musicRemainingSec % 60
                      ).padStart(2, "0")}`}
              </span>
            </button>
          )}
          <LuxCard className="px-4 py-2 flex items-center gap-2.5" spotlight={false}>
            <Users className="w-5 h-5 text-[#D4AF37]" />
            <span className="font-mono-num text-xl font-bold">{state.playerCount.toLocaleString("id-ID")}</span>
            <span className="text-[10.5px] text-[var(--text-secondary)] uppercase tracking-[0.18em] ml-1">
              Peserta
            </span>
          </LuxCard>
          <LuxCard variant="gold" className="px-4 py-2 font-mono-num text-xl font-bold tracking-[0.2em] text-[#F3DC94]" spotlight={false}>
            PIN {state.pin}
          </LuxCard>
          <button
            type="button"
            onClick={toggleMute}
            title={muted ? "Aktifkan Suara" : "Matikan Suara"}
            className="p-3 rounded-md lux-card hover:border-[#D4AF37] transition cursor-pointer"
          >
            {muted ? <VolumeX className="w-5 h-5 text-rose-400" /> : <Volume2 className="w-5 h-5 text-[#D4AF37]" />}
          </button>
        </div>
      </header>

      {/* Main Stage Arena */}
      <section className="flex-1 flex items-center justify-center py-8">
        <AnimatePresence mode="wait">
          {/* STAGE: LOBBY */}
          {state.phase === "LOBBY" && (
            <motion.div
              key="stage-lobby"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="max-w-6xl w-full grid lg:grid-cols-12 gap-10 items-center"
            >
              <div className="lg:col-span-7 space-y-6">
                <span className="inline-block px-4 py-1.5 rounded-sm bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#F3DC94] text-xs font-semibold uppercase tracking-[0.26em]">
                  {state.mode === "LIVE" ? "Live Executive Event" : "Self-Paced Assessment"}
                </span>
                <h1 className="font-display text-4xl lg:text-6xl font-bold tracking-tight leading-[1.08]">
                  {state.title}
                </h1>
                {state.subtitle && (
                  <p className="font-editorial italic text-2xl text-[var(--text-secondary)]">{state.subtitle}</p>
                )}

                <div className="pt-4">
                  <div className="text-[11px] uppercase tracking-[0.24em] text-[var(--text-secondary)] mb-3">
                    Peserta Terbaru Bergabung
                  </div>
                  <div className="flex flex-wrap gap-2 max-h-40 overflow-hidden">
                    {(state.recentPlayers ?? []).slice(0, 20).map((p) => (
                      <motion.span
                        key={p.id}
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="px-3.5 py-1.5 rounded-sm lux-card text-sm font-medium inline-flex items-center gap-2"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                        <span>{p.name}</span>
                      </motion.span>
                    ))}
                    {(state.recentPlayers ?? []).length === 0 && (
                      <span className="text-sm text-[var(--text-secondary)]">
                        Scan QR Code di samping atau masukkan PIN + Kode Validator untuk bergabung...
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5">
                <LuxCard variant="gold" corners className="p-9 text-center space-y-6">
                  <div className="text-xs uppercase tracking-[0.26em] text-[#D4AF37] font-bold">
                    Scan QR untuk Akses Langsung
                  </div>
                  <div className="bg-white p-5 rounded-sm inline-block shadow-2xl">
                    <QRCodeSVG value={joinUrl || `https://bps-quiz.app/play/${state.pin}`} size={220} level="M" />
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.24em] text-[var(--text-secondary)]">
                      Room PIN
                    </div>
                    <div className="font-mono-num text-5xl lg:text-6xl font-extrabold tracking-[0.28em] lux-gold-text mt-1">
                      {state.pin}
                    </div>
                  </div>
                </LuxCard>
              </div>
            </motion.div>
          )}

          {/* STAGE: QUESTION — SELF_PACED LIVE RACING LEADERBOARD */}
          {state.phase === "QUESTION" && state.mode === "SELF_PACED" && (
            <motion.div
              key="stage-self-paced-race"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="max-w-5xl w-full space-y-6"
            >
              <div className="text-center space-y-2">
                <span className="inline-block px-4 py-1 rounded-sm bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-bold uppercase tracking-[0.24em]">
                  Sesi Sedang Berlangsung • {state.totalQuestions} Soal
                </span>
                <h2 className="font-display text-3xl lg:text-5xl font-extrabold tracking-tight">
                  Klasemen Live — Top 10
                </h2>
                <p className="text-sm text-[var(--text-secondary)]">
                  Peserta sedang mengerjakan soal secara langsung di perangkat masing-masing
                </p>
              </div>

              <div className="space-y-2">
                {(state.leaderboard ?? []).slice(0, 10).map((entry) => (
                  <div
                    key={entry.playerId}
                    className={`lux-card rounded-md px-6 py-3.5 flex items-center justify-between gap-4 transition-all ${
                      entry.rank === 1 ? "border-[#D4AF37] bg-[#D4AF37]/10" : ""
                    }`}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-sm font-mono-num font-extrabold text-base flex items-center justify-center shrink-0 ${
                          entry.rank === 1
                            ? "lux-gold-gradient text-[#06080D]"
                            : "bg-white/[0.08] text-[var(--text-primary)]"
                        }`}
                      >
                        {entry.rank}
                      </span>
                      <div className="truncate">
                        <div className="font-display font-bold text-lg truncate">{entry.name}</div>
                        <div className="text-xs text-[var(--text-secondary)] truncate">
                          {entry.unit || entry.email}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className="text-xs font-mono-num text-sky-300 inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {formatDurationMs(entry.totalResponseMs)}
                      </span>
                      <span className="text-xs font-mono-num text-emerald-400">
                        {entry.correctCount}/{state.totalQuestions} Benar
                      </span>
                      <span className="font-mono-num text-2xl font-extrabold text-[#F3DC94]">
                        {entry.score.toLocaleString("id-ID")}
                      </span>
                    </div>
                  </div>
                ))}
                {(state.leaderboard ?? []).length === 0 && (
                  <LuxCard className="p-10 text-center text-sm text-[var(--text-secondary)]">
                    Menunggu jawaban pertama masuk dari peserta...
                  </LuxCard>
                )}
              </div>
            </motion.div>
          )}

          {/* STAGE: QUESTION (LIVE MODE) */}
          {state.phase === "QUESTION" && state.currentQuestion && (
            <motion.div
              key={`stage-q-${state.currentQuestionIndex}`}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -24 }}
              className="max-w-5xl w-full space-y-8"
            >
              <div className="flex items-center justify-between gap-4">
                <span className="px-4 py-2 rounded-sm lux-card font-mono-num text-sm font-bold tracking-[0.2em] text-[#F3DC94]">
                  SOAL {state.currentQuestionIndex + 1} / {state.totalQuestions}
                </span>

                <div className="flex items-center gap-4">
                  <LuxCard className="px-5 py-2 text-center" spotlight={false}>
                    <div className="text-[10px] uppercase tracking-[0.2em] text-[var(--text-secondary)]">
                      Menjawab
                    </div>
                    <div className="font-mono-num text-2xl font-bold text-emerald-400">
                      {state.answeredCount.toLocaleString("id-ID")}
                    </div>
                  </LuxCard>
                  <div
                    className={`px-6 py-2.5 rounded-md font-mono-num text-4xl font-extrabold flex items-center gap-2 ${
                      remainingSec <= 5
                        ? "bg-rose-500/20 text-rose-300 border border-rose-500/50 animate-pulse"
                        : "lux-gold-gradient text-[#06080D]"
                    }`}
                  >
                    <Clock className="w-7 h-7" />
                    <span>{remainingSec}</span>
                  </div>
                </div>
              </div>

              <LuxCard variant="gold" corners className="p-10 text-center">
                <h2 className="font-display text-3xl lg:text-5xl font-bold leading-snug whitespace-pre-line">
                  {state.currentQuestion.prompt}
                </h2>
              </LuxCard>

              {state.currentQuestion.options.length > 0 && (
                <div className="grid sm:grid-cols-2 gap-4">
                  {state.currentQuestion.options.map((opt, idx) => (
                    <motion.div
                      key={opt.id}
                      initial={{ opacity: 0, x: idx % 2 === 0 ? -16 : 16 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.08 }}
                      className="lux-card rounded-md p-6 flex items-center gap-5 border-l-[3px]"
                      style={{
                        borderLeftColor:
                          idx === 0 ? "#D4AF37" : idx === 1 ? "#38BDF8" : idx === 2 ? "#34D399" : "#A78BFA",
                      }}
                    >
                      <span className="w-12 h-12 rounded-sm bg-white/[0.08] font-mono-num font-bold text-xl flex items-center justify-center shrink-0">
                        {opt.id}
                      </span>
                      <span className="font-display text-xl lg:text-2xl font-semibold">{opt.text}</span>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* STAGE: REVEAL */}
          {state.phase === "REVEAL" && state.currentQuestion && state.reveal && (
            <motion.div
              key="stage-reveal"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="max-w-5xl w-full space-y-6"
            >
              <LuxCard variant="gold" corners className="p-8 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-[0.24em] text-[#D4AF37] font-bold">
                    Pembahasan &amp; Distribusi Jawaban
                  </span>
                  <span className="font-mono-num text-sm text-emerald-400 font-bold">
                    {state.reveal.correctCount.toLocaleString("id-ID")} /{" "}
                    {state.reveal.totalAnswered.toLocaleString("id-ID")} Benar
                  </span>
                </div>
                <h2 className="font-display text-2xl lg:text-3xl font-bold">{state.currentQuestion.prompt}</h2>
                {state.reveal.explanation && (
                  <p className="text-base text-[var(--text-secondary)] border-t border-[var(--border-subtle)] pt-3">
                    {state.reveal.explanation}
                  </p>
                )}
              </LuxCard>

              {state.currentQuestion.options.length > 0 ? (
                <div className="space-y-3">
                  {state.currentQuestion.options.map((opt, idx) => {
                    const count = state.reveal?.distribution[opt.id] ?? 0;
                    const total = Math.max(1, state.reveal?.totalAnswered ?? 1);
                    const pct = Math.round((count / total) * 100);
                    const isCorrect = state.reveal?.correctOptionIds.includes(opt.id);

                    return (
                      <div
                        key={opt.id}
                        className={`lux-card rounded-md p-5 space-y-2.5 ${
                          isCorrect ? "ring-1 ring-emerald-400 bg-emerald-500/10" : "opacity-80"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <span className="font-mono-num font-bold text-lg text-[#D4AF37]">{opt.id}.</span>
                            <span className="font-display font-semibold text-lg">{opt.text}</span>
                            {isCorrect && <CheckCircle2 className="w-5 h-5 text-emerald-400" />}
                          </div>
                          <span className="font-mono-num font-bold text-lg">
                            {count.toLocaleString("id-ID")} ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-2.5 rounded-sm bg-white/10 overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${pct}%` }}
                            transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
                            className={`h-full rounded-sm ${
                              isCorrect ? "bg-emerald-400" : BAR_COLORS[idx % BAR_COLORS.length]
                            }`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <LuxCard variant="gold" corners className="p-8 text-center">
                  <div className="text-xs uppercase tracking-[0.24em] text-emerald-400 font-bold mb-2">
                    Jawaban Benar
                  </div>
                  <div className="font-display text-3xl font-extrabold text-emerald-300">
                    {state.reveal.acceptedTexts?.join("  •  ")}
                  </div>
                </LuxCard>
              )}
            </motion.div>
          )}

          {/* STAGE: LEADERBOARD */}
          {state.phase === "LEADERBOARD" && (
            <motion.div
              key="stage-lb"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="max-w-4xl w-full space-y-6"
            >
              <div className="text-center space-y-2">
                <Trophy className="w-11 h-11 text-[#D4AF37] mx-auto" />
                <h2 className="font-display text-4xl font-bold tracking-tight">Klasemen Sementara — Top 10</h2>
              </div>

              <div className="space-y-2">
                {(state.leaderboard ?? []).slice(0, 10).map((entry, idx) => (
                  <motion.div
                    key={entry.playerId}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: idx * 0.05 }}
                    className={`lux-card rounded-md px-6 py-4 flex items-center justify-between gap-4 ${
                      entry.rank === 1 ? "border-[#D4AF37] bg-[#D4AF37]/10" : ""
                    }`}
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className={`w-10 h-10 rounded-sm font-mono-num font-extrabold text-lg flex items-center justify-center shrink-0 ${
                          entry.rank === 1
                            ? "lux-gold-gradient text-[#06080D]"
                            : "bg-white/[0.08] text-[var(--text-primary)]"
                        }`}
                      >
                        {entry.rank}
                      </span>
                      <div className="truncate">
                        <div className="font-display font-bold text-xl truncate">{entry.name}</div>
                        {entry.unit && (
                          <div className="text-xs text-[var(--text-secondary)] truncate">{entry.unit}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      {entry.streak >= 2 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-amber-500/15 text-amber-300 text-xs font-bold">
                          <Flame className="w-3.5 h-3.5" />
                          {entry.streak}x
                        </span>
                      )}
                      <span className="font-mono-num text-2xl font-extrabold text-[#F3DC94]">
                        {entry.score.toLocaleString("id-ID")}
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}

          {/* STAGE: PODIUM — Dramatic Sequential 3rd -> 2nd -> 1st Ceremony + Runner-Up List */}
          {state.phase === "PODIUM" && (
            <motion.div
              key="stage-podium"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="max-w-6xl w-full text-center space-y-8"
            >
              <motion.div
                initial={{ opacity: 0, y: -16 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-1.5"
              >
                <span className="text-xs uppercase tracking-[0.3em] text-[#D4AF37] font-bold">
                  Final Champions • {state.title}
                </span>
                <h2 className="font-editorial italic text-5xl lg:text-6xl font-bold lux-gold-text">
                  Podium Juara
                </h2>
              </motion.div>

              {/* Staged Architectural Pedestals: 2nd (Left) | 1st (Center Tallest) | 3rd (Right) */}
              <div className="grid md:grid-cols-3 gap-5 items-end pt-4 max-w-5xl mx-auto">
                {/* 2nd Place (Silver) */}
                {state.leaderboard?.[1] && (
                  <motion.div
                    initial={{ opacity: 0, y: 70 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.95, duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                    className="order-2 md:order-1 flex flex-col"
                  >
                    <LuxCard className="p-6 border-slate-300/35 rounded-b-none">
                      <span className="inline-block px-3 py-0.5 rounded-sm bg-slate-200/15 border border-slate-300/30 text-[10.5px] uppercase tracking-[0.22em] text-slate-200 font-bold">
                        Juara 2
                      </span>
                      <div className="font-display text-2xl font-bold mt-2.5 truncate">
                        {state.leaderboard[1].name}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                        {state.leaderboard[1].unit || state.leaderboard[1].email}
                      </div>
                      <div className="font-mono-num text-3xl font-extrabold text-slate-100 mt-3">
                        {state.leaderboard[1].score.toLocaleString("id-ID")}
                      </div>
                      <div className="text-[11px] font-mono-num text-[var(--text-secondary)] mt-1 flex items-center justify-center gap-2">
                        <span>{state.leaderboard[1].correctCount}/{state.totalQuestions} Benar</span>
                        <span>•</span>
                        <span className="text-sky-300 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDurationMs(state.leaderboard[1].totalResponseMs)}
                        </span>
                      </div>
                    </LuxCard>
                    <div className="h-24 rounded-b-md bg-gradient-to-b from-slate-300/20 to-slate-900/60 border-x border-b border-slate-300/25 flex items-center justify-center">
                      <span className="font-mono-num text-5xl font-extrabold text-slate-300/40">2</span>
                    </div>
                  </motion.div>
                )}

                {/* 1st Place (Grand Champion Gold) */}
                {state.leaderboard?.[0] && (
                  <motion.div
                    initial={{ opacity: 0, y: 95, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ delay: 1.55, duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
                    className="order-1 md:order-2 flex flex-col"
                  >
                    <motion.div
                      animate={{ y: [0, -6, 0] }}
                      transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
                      className="mb-2 flex justify-center"
                    >
                      <Crown className="w-12 h-12 text-[#F3DC94] drop-shadow-[0_0_18px_rgba(212,175,55,0.75)]" />
                    </motion.div>
                    <LuxCard variant="gold" corners className="p-8 animate-lux-glow rounded-b-none">
                      <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-sm lux-gold-gradient text-[#06080D] text-xs font-extrabold uppercase tracking-[0.2em]">
                        <Trophy className="w-3.5 h-3.5" />
                        <span>Juara 1 • Champion</span>
                      </div>
                      <div className="font-display text-3xl font-extrabold mt-3 lux-gold-text truncate">
                        {state.leaderboard[0].name}
                      </div>
                      <div className="text-sm text-[var(--text-secondary)] mt-1 truncate">
                        {state.leaderboard[0].unit || state.leaderboard[0].email}
                      </div>
                      <div className="font-mono-num text-4xl font-extrabold text-[#F3DC94] mt-4">
                        {state.leaderboard[0].score.toLocaleString("id-ID")}
                      </div>
                      <div className="text-xs font-mono-num mt-1.5 flex items-center justify-center gap-2">
                        <span className="text-emerald-400">
                          {state.leaderboard[0].correctCount}/{state.totalQuestions} Benar
                        </span>
                        <span className="text-[var(--text-secondary)]">•</span>
                        <span className="text-sky-300 inline-flex items-center gap-1 font-semibold">
                          <Clock className="w-3.5 h-3.5" />
                          {formatDurationMs(state.leaderboard[0].totalResponseMs)}
                        </span>
                      </div>
                    </LuxCard>
                    <div className="h-36 rounded-b-md bg-gradient-to-b from-[#D4AF37]/30 via-[#D4AF37]/12 to-[#06080D]/80 border-x border-b border-[#D4AF37]/45 flex items-center justify-center">
                      <span className="font-mono-num text-6xl font-extrabold text-[#F3DC94]/55">1</span>
                    </div>
                  </motion.div>
                )}

                {/* 3rd Place (Bronze) */}
                {state.leaderboard?.[2] && (
                  <motion.div
                    initial={{ opacity: 0, y: 60 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.35, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                    className="order-3 flex flex-col"
                  >
                    <LuxCard className="p-6 border-amber-600/40 rounded-b-none">
                      <span className="inline-block px-3 py-0.5 rounded-sm bg-amber-600/15 border border-amber-600/35 text-[10.5px] uppercase tracking-[0.22em] text-amber-400 font-bold">
                        Juara 3
                      </span>
                      <div className="font-display text-2xl font-bold mt-2.5 truncate">
                        {state.leaderboard[2].name}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                        {state.leaderboard[2].unit || state.leaderboard[2].email}
                      </div>
                      <div className="font-mono-num text-3xl font-extrabold text-amber-300 mt-3">
                        {state.leaderboard[2].score.toLocaleString("id-ID")}
                      </div>
                      <div className="text-[11px] font-mono-num text-[var(--text-secondary)] mt-1 flex items-center justify-center gap-2">
                        <span>{state.leaderboard[2].correctCount}/{state.totalQuestions} Benar</span>
                        <span>•</span>
                        <span className="text-sky-300 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatDurationMs(state.leaderboard[2].totalResponseMs)}
                        </span>
                      </div>
                    </LuxCard>
                    <div className="h-16 rounded-b-md bg-gradient-to-b from-amber-700/25 to-slate-900/60 border-x border-b border-amber-700/35 flex items-center justify-center">
                      <span className="font-mono-num text-4xl font-extrabold text-amber-500/45">3</span>
                    </div>
                  </motion.div>
                )}
              </div>

              {/* Runner-Up / Complete Top-10 Winners Strip (#4 - #10) */}
              {state.leaderboard && state.leaderboard.length > 3 && (
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 2.2, duration: 0.55 }}
                  className="max-w-5xl mx-auto pt-4"
                >
                  <div className="text-[10.5px] uppercase tracking-[0.26em] text-[var(--text-secondary)] font-semibold mb-3">
                    {state.leaderboard.length === 4
                      ? "Daftar Pemenang Peringkat 4"
                      : `Daftar Pemenang Peringkat 4 – ${Math.min(10, state.leaderboard.length)}`}
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-left">
                    {state.leaderboard.slice(3, 10).map((entry) => (
                      <div
                        key={entry.playerId}
                        className="lux-card rounded-md px-4 py-3 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono-num text-xs font-bold text-[#D4AF37]">#{entry.rank}</span>
                          <div className="truncate">
                            <div className="text-xs font-bold truncate">{entry.name}</div>
                            <div className="text-[10px] text-[var(--text-secondary)] truncate">
                              {entry.unit || "-"}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono-num">
                          <div className="text-xs font-bold text-[#F3DC94]">
                            {entry.score.toLocaleString("id-ID")}
                          </div>
                          <div className="text-[10px] text-sky-300">
                            {formatDurationMs(entry.totalResponseMs)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Prominent Autoplay Unlock Banner if browser blocked Podium MP3 */}
      {state.phase === "PODIUM" && audioBlocked && (
        <div className="fixed bottom-6 inset-x-0 flex justify-center z-40 px-4">
          <button
            type="button"
            onClick={startTwoMinuteBacksound}
            className="px-6 py-3.5 rounded-md lux-gold-gradient text-[#06080D] font-display font-bold text-sm uppercase tracking-[0.16em] inline-flex items-center gap-2.5 shadow-[0_12px_40px_rgba(212,175,55,0.5)] animate-bounce cursor-pointer"
          >
            <Music className="w-4 h-4" />
            <span>Klik di Sini untuk Putar Backsound Podium (2:00)</span>
          </button>
        </div>
      )}
    </main>
  );
}

export default function StageViewPage({ params }: { params: Promise<{ pin: string }> }) {
  const { pin } = use(params);
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#06080D]" />}>
      <StageViewInner pin={pin} />
    </Suspense>
  );
}
