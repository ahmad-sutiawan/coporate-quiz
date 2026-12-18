"use client";

import { Suspense, use, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Lock,
  Maximize2,
  Minimize2,
  Music,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxCard } from "@/components/LuxPrimitives";
import { useRoomSync } from "@/hooks/useRoomSync";
import { formatCountdownSec, formatDurationMs } from "@/lib/format";
import { soundEngine } from "@/lib/sound";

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
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [audioArmed, setAudioArmed] = useState(false);
  const [musicRemainingSec, setMusicRemainingSec] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [rankDeltas, setRankDeltas] = useState<Record<string, number>>({});

  const prevPhaseRef = useRef<string | null>(null);
  const lastCountdownSecRef = useRef<number>(-1);
  const prevRanksRef = useRef<Record<string, number>>({});
  const musicIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const confettiIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (grantKey) {
      setJoinUrl(`${window.location.origin}/play/${pin}?k=${encodeURIComponent(grantKey)}`);
    } else {
      setJoinUrl(`${window.location.origin}/play/${pin}`);
    }
  }, [pin, grantKey]);

  const handleArmAudio = async () => {
    const ok = await soundEngine.armStageAudio();
    if (ok) {
      setAudioArmed(true);
      setAudioBlocked(false);
    }
  };

  const startTwoMinuteBacksound = () => {
    soundEngine
      .startPodiumBacksound(120, () => {
        setMusicRemainingSec(0);
        if (musicIntervalRef.current) {
          clearInterval(musicIntervalRef.current);
          musicIntervalRef.current = null;
        }
      })
      .then((res) => {
        if (res.blocked) {
          setAudioBlocked(true);
          return;
        }
        setAudioBlocked(false);
        setAudioArmed(true);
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

  // Any first click/keydown on Stage tab arms audio so Countdown & Podium autoplay 100%
  useEffect(() => {
    const onGesture = () => {
      if (!soundEngine.audioArmed) {
        handleArmAudio();
      }
      if (state?.phase === "PODIUM" && audioBlocked) {
        startTwoMinuteBacksound();
      } else if (state?.phase === "QUESTION" && audioBlocked) {
        soundEngine.startQuizBgm().then((res) => {
          if (!res.blocked) setAudioBlocked(false);
        });
      }
    };
    window.addEventListener("pointerdown", onGesture, { passive: true });
    window.addEventListener("keydown", onGesture, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [state?.phase, audioBlocked]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      soundEngine.stopQuizBgm();
      soundEngine.stopPodiumBacksound();
      if (musicIntervalRef.current) clearInterval(musicIntervalRef.current);
      if (confettiIntervalRef.current) clearInterval(confettiIntervalRef.current);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen rejection
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    soundEngine.setMuted(nextMuted);
    setMuted(nextMuted);
  };

  // Track rank overtakes (salip-menyalip) for live delta badges
  useEffect(() => {
    const board = state?.leaderboard;
    if (!board || board.length === 0) return;

    const prev = prevRanksRef.current;
    const nextDeltas: Record<string, number> = {};
    const nextMap: Record<string, number> = {};

    for (const entry of board) {
      nextMap[entry.playerId] = entry.rank;
      if (prev[entry.playerId] !== undefined) {
        const diff = prev[entry.playerId] - entry.rank; // positive = moved UP!
        if (diff !== 0) nextDeltas[entry.playerId] = diff;
      }
    }

    prevRanksRef.current = nextMap;
    if (Object.keys(nextDeltas).length > 0) {
      setRankDeltas(nextDeltas);
    }
  }, [state?.leaderboard]);

  // Phase transition sound & confetti controller
  useEffect(() => {
    if (!state) return;
    const phaseKey = `${state.phase}:${state.currentQuestionIndex}`;
    if (prevPhaseRef.current !== phaseKey) {
      prevPhaseRef.current = phaseKey;
      lastCountdownSecRef.current = -1;

      if (state.phase === "LOBBY") {
        soundEngine.stopQuizBgm();
        soundEngine.stopPodiumBacksound();
        setMusicRemainingSec(0);
        if (confettiIntervalRef.current) {
          clearInterval(confettiIntervalRef.current);
          confettiIntervalRef.current = null;
        }
      } else if (state.phase === "QUESTION") {
        soundEngine.stopPodiumBacksound();
        setMusicRemainingSec(0);
        if (confettiIntervalRef.current) {
          clearInterval(confettiIntervalRef.current);
          confettiIntervalRef.current = null;
        }
        soundEngine.questionStart();
        soundEngine.startQuizBgm().then((res) => {
          if (res.blocked) {
            setAudioBlocked(true);
          } else {
            setAudioBlocked(false);
            setAudioArmed(true);
          }
        });
      } else if (state.phase === "COUNTDOWN") {
        soundEngine.stopQuizBgm();
      } else if (state.phase === "LEADERBOARD") {
        soundEngine.stopQuizBgm();
        soundEngine.reveal();
      } else if (state.phase === "PODIUM") {
        soundEngine.stopQuizBgm();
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

  // Unified server-synced, strictly monotonic countdown ticker for QUESTION, LEADERBOARD, and COUNTDOWN (10 -> 1)
  const phase = state?.phase;
  const phaseEndsAt = state?.phaseEndsAt ?? 0;

  useEffect(() => {
    if (!phase || phaseEndsAt <= 0) {
      setRemainingSec(0);
      return;
    }

    // Seed initial remaining seconds cleanly for this phase window
    const initialDiff = Math.max(0, Math.ceil((phaseEndsAt - getServerNow()) / 1000));
    setRemainingSec(initialDiff);

    const tick = () => {
      const rawDiff = Math.max(0, Math.ceil((phaseEndsAt - getServerNow()) / 1000));
      setRemainingSec((prev) => {
        // Strictly monotonic within the same phaseEndsAt: never bounce upward due to network/cache jitter
        const next = prev > 0 ? Math.min(prev, rawDiff) : rawDiff;
        if (phase === "COUNTDOWN" && next > 0 && next <= 10 && next !== lastCountdownSecRef.current) {
          lastCountdownSecRef.current = next;
          soundEngine.countdownBeat(next);
        } else if (
          phase === "QUESTION" &&
          next > 0 &&
          next <= 10 &&
          next !== lastCountdownSecRef.current
        ) {
          lastCountdownSecRef.current = next;
          soundEngine.tick(next <= 3);
        }
        return next;
      });
    };

    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [phase, phaseEndsAt, getServerNow]);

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
      <header className="flex flex-wrap items-center justify-between gap-4">
        <BrandMark logoDataUrl={state.logoDataUrl} organization={state.organization} size="lg" />

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Audio Pre-Arm Pill (Lobby / Question / Leaderboard) */}
          {state.phase !== "PODIUM" && (
            <button
              type="button"
              onClick={handleArmAudio}
              className={`h-11 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                audioArmed
                  ? "bg-emerald-500/15 border border-emerald-500/35 text-emerald-300"
                  : "lux-gold-gradient text-[#06080D] animate-pulse"
              }`}
            >
              {audioArmed ? <CheckCircle2 className="w-4 h-4" /> : <Music className="w-4 h-4" />}
              <span>{audioArmed ? "Audio Panggung Siap" : "Aktifkan Audio Panggung"}</span>
            </button>
          )}

          {/* Podium Music Status */}
          {state.phase === "PODIUM" && (audioBlocked || musicRemainingSec > 0) && (
            <button
              type="button"
              onClick={audioBlocked ? startTwoMinuteBacksound : toggleMute}
              className={`h-11 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                audioBlocked
                  ? "lux-gold-gradient text-[#06080D] animate-pulse"
                  : "lux-card border-[#D4AF37]/40 text-[#F3DC94]"
              }`}
            >
              <Music className="w-4 h-4" />
              <span>
                {audioBlocked
                  ? "Putar Backsound (2:00)"
                  : muted
                    ? "Backsound Dimatikan"
                    : `Backsound ${formatCountdownSec(musicRemainingSec)}`}
              </span>
            </button>
          )}

          {/* Large Global Session Countdown Clock in Header during QUESTION */}
          {state.phase === "QUESTION" && state.phaseEndsAt > 0 && (
            <div
              className={`h-14 px-6 rounded-xl font-mono-num text-3xl sm:text-4xl font-extrabold inline-flex items-center gap-2.5 border shadow-lg ${
                remainingSec <= 60
                  ? "bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse"
                  : "lux-gold-gradient text-[#06080D] border-transparent"
              }`}
            >
              <Clock className="w-6 h-6 sm:w-7 sm:h-7" />
              <span>{formatCountdownSec(remainingSec)}</span>
            </div>
          )}

          {/* Uniform Single-Line Participant Count Pill */}
          <div className="h-11 px-4 rounded-lg lux-card inline-flex items-center gap-2">
            <Users className="w-4 h-4 text-[#D4AF37]" />
            <span className="font-mono-num text-base font-bold text-white">
              {state.playerCount.toLocaleString("id-ID")}
            </span>
            <span className="text-[11px] text-[var(--text-secondary)] uppercase tracking-[0.14em] font-medium">
              Peserta
            </span>
          </div>

          {/* Show Kode Validator in Header during LOBBY (Room PIN is displayed large under QR) */}
          {state.phase === "LOBBY" && state.accessCode && (
            <div className="h-11 px-4 rounded-lg lux-card-gold inline-flex items-center gap-2 font-mono-num text-base font-bold tracking-[0.14em] text-[#F3DC94]">
              <span className="text-[11px] text-[var(--text-secondary)] uppercase tracking-[0.14em] font-medium">
                Kode
              </span>
              <span>{state.accessCode}</span>
            </div>
          )}

          {/* Mute Toggle */}
          <button
            type="button"
            onClick={toggleMute}
            title={muted ? "Aktifkan Suara" : "Matikan Suara"}
            className="h-11 w-11 rounded-lg lux-card hover:border-[#D4AF37] inline-flex items-center justify-center transition cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-[#D4AF37]" />}
          </button>

          {/* Fullscreen Mode Toggle (hides browser tabs & bookmarks on projector) */}
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? "Keluar Mode Layar Penuh" : "Mode Layar Penuh (Sembunyikan Tab & Bookmark)"}
            className={`h-11 px-3.5 rounded-lg inline-flex items-center gap-2 text-xs font-semibold transition cursor-pointer ${
              isFullscreen
                ? "bg-[#D4AF37]/20 border border-[#D4AF37]/50 text-[#F3DC94]"
                : "lux-card hover:border-[#D4AF37] text-[var(--text-primary)]"
            }`}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4 text-[#D4AF37]" />}
            <span className="hidden sm:inline">{isFullscreen ? "Keluar" : "Fullscreen"}</span>
          </button>
        </div>
      </header>

      {/* Main Stage Arena */}
      <section className="flex-1 flex items-center justify-center py-6">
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
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-block px-4 py-1.5 rounded-sm bg-[#D4AF37]/15 border border-[#D4AF37]/35 text-[#F3DC94] text-xs font-semibold uppercase tracking-[0.26em]">
                    Live Racing Quiz
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm lux-card text-xs font-mono-num text-sky-300 font-semibold">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Durasi {state.sessionDurationMin ?? 10} Menit • {state.totalQuestions} Soal</span>
                  </span>
                </div>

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
                    <QRCodeSVG value={joinUrl || `https://quiz.besibps.com/play/${state.pin}`} size={220} level="M" />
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

          {/* STAGE: QUESTION — LIVE REALTIME RACING LEADERBOARD (SALIP-MENYALIP TANPA REFRESH!) */}
          {state.phase === "QUESTION" && (
            <motion.div
              key="stage-live-race"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="max-w-5xl w-full space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <span className="inline-flex items-center gap-2 px-3 py-1 rounded-sm bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-bold uppercase tracking-[0.22em]">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    <span>Live Racing Klasemen • Realtime</span>
                  </span>
                  <h2 className="font-display text-3xl lg:text-4xl font-extrabold tracking-tight mt-2">
                    {state.title}
                  </h2>
                </div>
                <div className="text-xs text-[var(--text-secondary)] font-mono-num">
                  Urutan: Jawaban Benar → Waktu Tercepat
                </div>
              </div>

              <div className="space-y-2.5">
                {(state.leaderboard ?? []).slice(0, 10).map((entry) => {
                  const delta = rankDeltas[entry.playerId] ?? 0;
                  const pct = Math.min(100, Math.round((entry.correctCount / Math.max(1, state.totalQuestions)) * 100));
                  return (
                    <motion.div
                      key={entry.playerId}
                      layout
                      transition={{ type: "spring", stiffness: 280, damping: 28 }}
                      className={`lux-card rounded-md px-5 py-3.5 relative overflow-hidden ${
                        entry.rank === 1
                          ? "border-[#D4AF37] bg-[#D4AF37]/12 shadow-[0_0_30px_-12px_rgba(212,175,55,0.45)]"
                          : entry.rank === 2
                            ? "border-slate-300/35"
                            : entry.rank === 3
                              ? "border-amber-600/40"
                              : ""
                      }`}
                    >
                      {/* Subtle progress background bar */}
                      <div
                        className="absolute inset-y-0 left-0 bg-[#D4AF37]/[0.06] pointer-events-none transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />

                      <div className="relative z-10 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                          <span
                            className={`w-10 h-10 rounded-sm font-mono-num font-extrabold text-lg flex items-center justify-center shrink-0 ${
                              entry.rank === 1
                                ? "lux-gold-gradient text-[#06080D]"
                                : entry.rank === 2
                                  ? "bg-slate-200/20 text-slate-100"
                                  : entry.rank === 3
                                    ? "bg-amber-600/25 text-amber-300"
                                    : "bg-white/[0.07] text-[var(--text-primary)]"
                            }`}
                          >
                            {entry.rank}
                          </span>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-display font-bold text-lg lg:text-xl truncate">
                                {entry.name}
                              </span>
                              {delta > 0 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-emerald-500/20 text-emerald-300 font-mono-num text-[11px] font-bold">
                                  <ArrowUp className="w-3 h-3" />
                                  {delta}
                                </span>
                              )}
                              {delta < 0 && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-rose-500/15 text-rose-300 font-mono-num text-[11px] font-bold">
                                  <ArrowDown className="w-3 h-3" />
                                  {Math.abs(delta)}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-[var(--text-secondary)] truncate">
                              {entry.unit || entry.email}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-5 shrink-0 font-mono-num">
                          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-sky-300 font-semibold">
                            <Clock className="w-3.5 h-3.5" />
                            {formatDurationMs(entry.totalResponseMs)}
                          </span>
                          <span className="px-2.5 py-1 rounded-sm bg-emerald-500/15 text-emerald-300 text-xs font-bold">
                            {entry.correctCount}/{state.totalQuestions} Benar
                          </span>
                          <span className="text-2xl font-extrabold text-[#F3DC94] min-w-[84px] text-right">
                            {entry.score.toLocaleString("id-ID")}
                          </span>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
                {(state.leaderboard ?? []).length === 0 && (
                  <LuxCard className="p-12 text-center text-base text-[var(--text-secondary)]">
                    Kuis telah dimulai! Menunggu peserta pertama mencetak poin...
                  </LuxCard>
                )}
              </div>
            </motion.div>
          )}

          {/* STAGE: LEADERBOARD — JEDA 1 MENIT KLASEMEN AKHIR SEBELUM COUNTDOWN 10 -> 1 */}
          {state.phase === "LEADERBOARD" && (
            <motion.div
              key="stage-final-lb"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="max-w-5xl w-full space-y-6"
            >
              <div className="text-center space-y-2.5">
                <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-sm bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold uppercase tracking-[0.24em]">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Waktu Sesi Habis • Semua Jawaban Terkunci</span>
                </span>
                <h2 className="font-display text-4xl lg:text-5xl font-extrabold tracking-tight">
                  Klasemen Akhir — Top 10
                </h2>
                {state.phaseEndsAt > 0 && (
                  <div className="inline-flex items-center gap-2 px-5 py-2 rounded-md bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#F3DC94] font-mono-num text-sm font-bold">
                    <Clock className="w-4 h-4" />
                    <span>Menuju Hitung Mundur Podium dalam {formatCountdownSec(remainingSec)}</span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                {(state.leaderboard ?? []).slice(0, 10).map((entry, idx) => (
                  <motion.div
                    key={entry.playerId}
                    initial={{ opacity: 0, x: -20 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: idx * 0.05 }}
                    className={`lux-card rounded-md px-6 py-3.5 flex items-center justify-between gap-4 ${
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
                        <div className="text-xs text-[var(--text-secondary)] truncate">
                          {entry.unit || entry.email}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0 font-mono-num">
                      <span className="text-xs text-sky-300 inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {formatDurationMs(entry.totalResponseMs)}
                      </span>
                      <span className="text-xs text-emerald-400">
                        {entry.correctCount}/{state.totalQuestions} Benar
                      </span>
                      {entry.streak >= 2 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-amber-500/15 text-amber-300 text-xs font-bold">
                          <Flame className="w-3.5 h-3.5" />
                          {entry.streak}x
                        </span>
                      )}
                      <span className="text-2xl font-extrabold text-[#F3DC94]">
                        {entry.score.toLocaleString("id-ID")}
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          )}

          {/* STAGE: COUNTDOWN — ALERT WAKTU HABIS + DRAMATIC FULLSCREEN 10 -> 1 BEFORE PODIUM */}
          {state.phase === "COUNTDOWN" && (
            <motion.div
              key="stage-dramatic-countdown"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="relative flex flex-col items-center justify-center text-center w-full py-10"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-sm bg-rose-500/20 border border-rose-500/50 text-rose-300 text-xs sm:text-sm font-extrabold uppercase tracking-[0.28em] mb-4 animate-pulse"
              >
                <Lock className="w-4 h-4" />
                <span>WAKTU HABIS! SEMUA JAWABAN TERKUNCI</span>
              </motion.div>

              <motion.span
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-xs sm:text-sm uppercase tracking-[0.38em] text-[#D4AF37] font-bold mb-6"
              >
                {remainingSec <= 3 ? "BERSIAP... JUARA AKAN DIUMUMKAN!" : "MENUJU PODIUM JUARA DALAM"}
              </motion.span>

              <div className="relative flex items-center justify-center w-64 h-64 sm:w-80 sm:h-80">
                {/* Expanding golden shockwave rings */}
                <motion.div
                  key={`ring1-${remainingSec}`}
                  initial={{ scale: 0.65, opacity: 0.9 }}
                  animate={{ scale: 2.1, opacity: 0 }}
                  transition={{ duration: 0.95, ease: "easeOut" }}
                  className={`absolute inset-0 rounded-full border-2 ${
                    remainingSec <= 3 ? "border-[#F3DC94]" : "border-[#D4AF37]/70"
                  }`}
                />
                <motion.div
                  key={`ring2-${remainingSec}`}
                  initial={{ scale: 0.8, opacity: 0.7 }}
                  animate={{ scale: 1.65, opacity: 0 }}
                  transition={{ duration: 0.85, delay: 0.1, ease: "easeOut" }}
                  className="absolute inset-4 rounded-full border border-[#D4AF37]/50"
                />

                {/* Giant Dramatic Countdown Numeral */}
                <AnimatePresence mode="popLayout">
                  <motion.div
                    key={remainingSec}
                    initial={{ scale: 2.2, opacity: 0, filter: "blur(8px)" }}
                    animate={{ scale: 1, opacity: 1, filter: "blur(0px)" }}
                    exit={{ scale: 0.45, opacity: 0, filter: "blur(6px)" }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    className={`font-mono-num font-extrabold leading-none select-none ${
                      remainingSec <= 3
                        ? "text-[160px] sm:text-[210px] lux-gold-text drop-shadow-[0_0_50px_rgba(212,175,55,0.85)]"
                        : "text-[130px] sm:text-[180px] text-white drop-shadow-[0_0_30px_rgba(212,175,55,0.45)]"
                    }`}
                  >
                    {Math.max(1, remainingSec)}
                  </motion.div>
                </AnimatePresence>
              </div>

              <p className="font-editorial italic text-2xl sm:text-3xl text-[var(--text-secondary)] mt-8">
                {state.title}
              </p>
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

              <div className="grid md:grid-cols-3 gap-5 items-end pt-4 max-w-5xl mx-auto">
                {/* 2nd Place */}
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
                        <span>
                          {state.leaderboard[1].correctCount}/{state.totalQuestions} Benar
                        </span>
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

                {/* 1st Place */}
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

                {/* 3rd Place */}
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
                        <span>
                          {state.leaderboard[2].correctCount}/{state.totalQuestions} Benar
                        </span>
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

      {/* Emergency Autoplay Fallback Button if operator never clicked during Lobby */}
      {state.phase === "PODIUM" && audioBlocked && (
        <div className="fixed bottom-12 inset-x-0 flex justify-center z-40 px-4">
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

      {/* Clean Corporate Copyright Footer */}
      <footer className="pt-4 border-t border-[var(--border-subtle)] text-center text-xs text-[var(--text-secondary)]">
        IT Department - BPS © {new Date().getFullYear()}
      </footer>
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
