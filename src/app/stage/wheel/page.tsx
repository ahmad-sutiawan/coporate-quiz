"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import confetti from "canvas-confetti";
import {
  Lock,
  Maximize2,
  Minimize2,
  Radio,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { EnterpriseStageBackground } from "@/components/EnterpriseStageBackground";
import { SpinningWheelCanvas } from "@/components/SpinningWheelCanvas";
import { useWheelSync } from "@/hooks/useWheelSync";
import { soundEngine } from "@/lib/sound";
import {
  WheelActiveSpin,
  computeWheelSegments,
  getEligibleParticipants,
} from "@/lib/wheel";

function WheelStageInner() {
  const searchParams = useSearchParams();
  const stageKey = searchParams.get("k")?.trim() || null;

  const { state, loading, error, accessDenied, connected, getServerNow } = useWheelSync({
    stageKey,
    enabled: Boolean(stageKey),
    intervalMs: 500,
  });

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [audioArmed, setAudioArmed] = useState(false);
  const [revealedSpinId, setRevealedSpinId] = useState<string | null>(null);
  const celebratedSpinIdRef = useRef<string | null>(null);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Reset winner reveal when Admin clears activeSpin
  useEffect(() => {
    if (!state?.activeSpin) {
      setRevealedSpinId(null);
      celebratedSpinIdRef.current = null;
    }
  }, [state?.activeSpin]);

  const fireCelebrationConfetti = useCallback(() => {
    const colors = ["#1E2D45", "#C99A2E", "#1E7E45", "#1D6FA5", "#C9701B"];
    confetti({
      particleCount: 110,
      spread: 95,
      startVelocity: 48,
      origin: { y: 0.52 },
      colors,
    });
    setTimeout(() => {
      confetti({
        particleCount: 65,
        angle: 60,
        spread: 65,
        origin: { x: 0.08, y: 0.65 },
        colors,
      });
      confetti({
        particleCount: 65,
        angle: 120,
        spread: 65,
        origin: { x: 0.92, y: 0.65 },
        colors,
      });
    }, 240);
  }, []);

  const handleArmAudio = async () => {
    const ok = await soundEngine.armStageAudio();
    if (ok) {
      setAudioArmed(true);
      setSoundEnabled(true);
    }
  };

  const handleToggleSound = async () => {
    if (!audioArmed) {
      await handleArmAudio();
      return;
    }
    setSoundEnabled((v) => !v);
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const eligibleParticipants = useMemo(() => {
    if (!state) return [];
    return getEligibleParticipants(state.participants, state.settings.autoRemoveWinner);
  }, [state]);

  const segments = useMemo(() => {
    if (!state) return [];
    return computeWheelSegments(eligibleParticipants, state.settings.probabilityMode);
  }, [eligibleParticipants, state]);

  const activeSpin = state?.activeSpin ?? null;
  const isSpinningNow = Boolean(activeSpin && revealedSpinId !== activeSpin.spinId);
  const revealedWinner =
    activeSpin && revealedSpinId === activeSpin.spinId ? activeSpin.winnerSnapshot : null;

  const handleSyncedSpinComplete = useCallback(
    (spin: WheelActiveSpin) => {
      setRevealedSpinId(spin.spinId);
      if (celebratedSpinIdRef.current !== spin.spinId) {
        celebratedSpinIdRef.current = spin.spinId;
        if (soundEnabled) {
          soundEngine.wheelWin();
        }
        fireCelebrationConfetti();
      }
    },
    [soundEnabled, fireCelebrationConfetti]
  );

  // Access Denied / Invalid Stage Key
  if (accessDenied) {
    return (
      <main className="min-h-screen bg-[#0D1117] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#161B22] border border-white/10 rounded-2xl p-8 text-center shadow-2xl">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center mx-auto mb-5">
            <Lock className="w-7 h-7 text-amber-300" />
          </div>
          <h1 className="font-display text-2xl font-bold">Layar Panggung Terkunci</h1>
          <p className="text-sm text-neutral-300 mt-3 leading-relaxed">
            {error ||
              "URL Layar Panggung memerlukan kode akses resmi dari Panel Admin agar data peserta tetap terlindungi."}
          </p>
          <p className="text-xs text-neutral-400 mt-4">
            Buka <strong>Panel Admin Spinner</strong> dan klik tombol{" "}
            <strong className="text-amber-300">Buka Layar Panggung</strong> atau salin link panggung
            terbaru.
          </p>
        </div>
      </main>
    );
  }

  if (loading || !state) {
    return (
      <main className="min-h-screen bg-[#F6F6F4] text-[#111318] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-3 border-[#111318]/20 border-t-[#111318] rounded-full animate-spin mx-auto" />
          <div className="text-sm font-medium text-[#475569]">
            Menghubungkan Layar Panggung...
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="font-java-enterprise relative min-h-screen flex flex-col text-[#111318] overflow-hidden">
      <EnterpriseStageBackground />

      {/* Minimal Stage Top Bar */}
      <header className="sticky top-0 z-30 bg-[#111318]/92 backdrop-blur-md text-white border-b border-white/10">
        <div className="max-w-[1600px] mx-auto px-5 sm:px-8 h-15 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <BrandMark organization="BPS LUCKY WHEEL" size="sm" />
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/8 border border-white/10 text-[11px] font-semibold tracking-wide text-neutral-200">
              <span
                className={`w-2 h-2 rounded-full ${
                  connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                }`}
              />
              <span>{connected ? "LAYAR PANGGUNG • LIVE" : "MENYAMBUNGKAN..."}</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 text-xs font-mono-num text-neutral-200">
              <Users className="w-3.5 h-3.5 text-[#C8A24A]" />
              <span>{eligibleParticipants.length} Peserta Aktif</span>
            </span>

            {/* Audio Toggle / Arm Stage Audio */}
            <button
              type="button"
              onClick={handleToggleSound}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                !audioArmed
                  ? "bg-[#C8A24A] hover:bg-[#D9B55B] text-[#111318]"
                  : soundEnabled
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-white/8 text-neutral-400"
              }`}
              title="Aktifkan/Matikan Audio Panggung"
            >
              {soundEnabled && audioArmed ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>
                {!audioArmed
                  ? "Aktifkan Audio"
                  : soundEnabled
                    ? "Audio Panggung ON"
                    : "Mute"}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-neutral-200 transition-colors cursor-pointer"
              title="Layar Penuh (Fullscreen)"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {isFullscreen ? "Keluar Fullscreen" : "Fullscreen"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Center Stage Presentation */}
      <section className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 sm:px-8 py-4">
        <div className="relative w-full max-w-5xl bg-white/86 backdrop-blur-md border border-[#1E2D45]/12 rounded-3xl shadow-[0_24px_64px_rgba(30,45,69,0.10)] px-6 sm:px-10 py-5 sm:py-7 flex flex-col items-center justify-center overflow-hidden">
          {/* Subtle top gold accent hairline */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-[#C99A2E]/80 to-transparent" />
          {/* Executive gold corner brackets */}
          <span className="pointer-events-none absolute top-4 left-4 w-5 h-5 border-t-2 border-l-2 border-[#C99A2E]/45 rounded-tl-md" />
          <span className="pointer-events-none absolute top-4 right-4 w-5 h-5 border-t-2 border-r-2 border-[#C99A2E]/45 rounded-tr-md" />
          <span className="pointer-events-none absolute bottom-4 left-4 w-5 h-5 border-b-2 border-l-2 border-[#C99A2E]/45 rounded-bl-md" />
          <span className="pointer-events-none absolute bottom-4 right-4 w-5 h-5 border-b-2 border-r-2 border-[#C99A2E]/45 rounded-br-md" />

          <div className="text-center mb-2">
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-[#111318]">
              {state.eventTitle}
            </h1>
          </div>

          <SpinningWheelCanvas
            segments={segments}
            spinDurationSec={state.settings.spinDurationSec}
            soundEnabled={soundEnabled && audioArmed}
            showTicketsOnWheel={state.settings.showTicketsOnWheel}
            isSpinning={isSpinningNow}
            activeSpin={activeSpin}
            idleRotation={state.currentRotation}
            getServerNow={getServerNow}
            onSyncedSpinComplete={handleSyncedSpinComplete}
            interactive={false}
            size={640}
          />

          <div className="mt-3 flex items-center gap-2 text-xs font-medium text-[#64748B]">
            <Radio
              className={`w-3.5 h-3.5 ${
                isSpinningNow ? "text-amber-600 animate-spin" : "text-emerald-600"
              }`}
            />
            <span>
              {isSpinningNow
                ? "Mengundi pemenang..."
                : revealedWinner
                  ? "Pemenang terpilih — menunggu operator melanjutkan"
                  : segments.length === 0
                    ? "Menunggu operator memuat daftar peserta"
                    : "Tersinkronisasi dengan Panel Admin"}
            </span>
          </div>
        </div>
      </section>

      {/* GRAND STAGE WINNER ANNOUNCEMENT OVERLAY (Read-Only, Dismissed by Admin) */}
      <AnimatePresence>
        {revealedWinner && (
          <motion.div
            key="stage-winner-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-[#0F172A]/78 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.86, opacity: 0, y: 24 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              className="w-full max-w-2xl bg-white border border-[#E6E8EC] rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="bg-[#111318] px-8 py-5 flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-[#C8A24A] flex items-center justify-center shadow-lg">
                    <Trophy className="w-5 h-5 text-[#111318]" />
                  </div>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-[0.2em] text-[#E5CB84]">
                      Selamat Kepada Pemenang
                    </div>
                    <div className="text-sm font-medium text-neutral-300 mt-0.5">
                      {state.eventTitle}
                    </div>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-mono-num text-[#E5CB84] font-semibold">
                  Putaran #{state.historyCount + 1}
                </span>
              </div>

              <div className="px-8 py-10 text-center">
                <h2 className="font-display text-4xl sm:text-6xl font-extrabold text-[#111318] leading-tight">
                  {revealedWinner.name}
                </h2>
                <div className="w-24 h-1 bg-[#C8A24A] mx-auto mt-5 rounded-full" />

                {(revealedWinner.employeeId ||
                  revealedWinner.department ||
                  revealedWinner.company) && (
                  <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-center">
                    <div className="px-4 py-4 rounded-2xl bg-[#F8F9FA] border border-[#ECEDF0]">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                        ID
                      </div>
                      <div className="font-mono-num text-lg font-bold text-[#111318] mt-1.5 truncate">
                        {revealedWinner.employeeId || "-"}
                      </div>
                    </div>
                    <div className="px-4 py-4 rounded-2xl bg-[#F8F9FA] border border-[#ECEDF0]">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                        Bagian
                      </div>
                      <div className="text-lg font-bold text-[#111318] mt-1.5 leading-snug break-words">
                        {revealedWinner.department || "-"}
                      </div>
                    </div>
                    <div className="px-4 py-4 rounded-2xl bg-[#F8F9FA] border border-[#ECEDF0]">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
                        PT
                      </div>
                      <div className="text-lg font-bold text-emerald-700 mt-1.5 leading-snug break-words">
                        {revealedWinner.company || "-"}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

export default function WheelStagePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-[#F6F6F4] flex items-center justify-center">
          <div className="w-10 h-10 border-3 border-[#111318]/20 border-t-[#111318] rounded-full animate-spin" />
        </main>
      }
    >
      <WheelStageInner />
    </Suspense>
  );
}
