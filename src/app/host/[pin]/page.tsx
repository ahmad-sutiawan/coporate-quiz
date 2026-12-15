"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Flag,
  KeyRound,
  Layers,
  Lock,
  Monitor,
  Play,
  RotateCcw,
  Settings2,
  SkipForward,
  Unlock,
  UserX,
  Users,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxButton, LuxCard } from "@/components/LuxPrimitives";
import { exportLeaderboardToCsv, exportSessionToExcel } from "@/lib/excel-io";
import { formatCountdownSec, formatDurationMs } from "@/lib/format";
import type { LeaderboardEntry, PlayerRecord, Question, RoomExportData, RoomPublicState } from "@/types/quiz";

interface HostDashboardData {
  state: RoomPublicState;
  accessCode: string;
  accessGrantKey: string;
  players: PlayerRecord[];
  totalPlayers: number;
  questions: Question[];
  leaderboard: LeaderboardEntry[];
  adapter: string;
}

export default function HostControllerPage({ params }: { params: Promise<{ pin: string }> }) {
  const { pin } = use(params);
  const router = useRouter();
  const [hostToken, setHostToken] = useState<string | null>(null);
  const [data, setData] = useState<HostDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [autoReveal, setAutoReveal] = useState(false);
  const [remainingSec, setRemainingSec] = useState(0);
  const [editingConfig, setEditingConfig] = useState(false);
  const [editPin, setEditPin] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editDuration, setEditDuration] = useState(10);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const clockOffsetRef = useRef<number>(0);
  const autoRevealFiredForRef = useRef<string | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem(`bps_quiz_host_${pin}`);
    if (saved) setHostToken(saved);
  }, [pin]);

  const fetchHostData = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (hostToken) headers.Authorization = `Bearer ${hostToken}`;
      const t0 = Date.now();
      const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/host`, {
        headers,
        cache: "no-store",
      });
      const t1 = Date.now();
      if (!res.ok) {
        if (res.status === 401 || res.status === 404) {
          setError("Sesi Host tidak valid atau ruangan telah berakhir.");
        }
        return;
      }
      const json = (await res.json()) as HostDashboardData;
      // Sync Host timer with VPS/Server clock so device clock skew NEVER breaks countdown or auto-reveal
      if (json.state?.serverTime) {
        const estimatedServerNow = json.state.serverTime + Math.round((t1 - t0) / 2);
        clockOffsetRef.current = estimatedServerNow - t1;
      }
      setData(json);
      setError(null);
    } catch {
      // Retry next poll
    }
  }, [pin, hostToken]);

  useEffect(() => {
    fetchHostData();
    const id = setInterval(fetchHostData, 1500);
    return () => clearInterval(id);
  }, [fetchHostData]);

  const sendAction = useCallback(
    async (
      action:
        | "START_QUIZ"
        | "NEXT_PHASE"
        | "JUMP_QUESTION"
        | "LOCK_ROOM"
        | "UNLOCK_ROOM"
        | "KICK_PLAYER"
        | "END_QUIZ"
        | "RESTART_ROOM",
      extra?: { questionIndex?: number; playerId?: string }
    ) => {
      if (busy) return;
      setBusy(true);
      try {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (hostToken) headers.Authorization = `Bearer ${hostToken}`;
        const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/host`, {
          method: "POST",
          headers,
          body: JSON.stringify({ action, ...extra }),
        });
        if (res.ok) await fetchHostData();
      } finally {
        setBusy(false);
      }
    },
    [busy, hostToken, pin, fetchHostData]
  );

  // Live server-synced countdown ticker on Host Controller (for QUESTION, LEADERBOARD 60s, COUNTDOWN 10s)
  useEffect(() => {
    const st = data?.state;
    if (!st || st.phaseEndsAt <= 0) {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      const serverNow = Date.now() + clockOffsetRef.current;
      const diff = Math.max(0, Math.ceil((st.phaseEndsAt - serverNow) / 1000));
      setRemainingSec(diff);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [data?.state]);

  const handleExport = async (format: "xlsx" | "csv") => {
    if (exporting) return;
    setExporting(true);
    try {
      const headers: Record<string, string> = {};
      if (hostToken) headers.Authorization = `Bearer ${hostToken}`;
      const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/export`, { headers });
      if (!res.ok) return;
      const exportData = (await res.json()) as RoomExportData;
      if (format === "xlsx") exportSessionToExcel(exportData);
      else exportLeaderboardToCsv(exportData);
    } finally {
      setExporting(false);
    }
  };

  const handleRestartRoom = async () => {
    const confirmed = window.confirm(
      "Mulai ulang sesi ini dari 0 peserta?\n\nSemua peserta lama, jawaban & skor akan dihapus bersih dan ruangan kembali ke Lobby (pastikan Anda sudah mengunduh laporan Excel terlebih dahulu jika diperlukan)."
    );
    if (!confirmed) return;
    await sendAction("RESTART_ROOM");
    if (data) {
      setEditPin(data.state.pin);
      setEditCode(data.accessCode);
      setEditDuration(data.state.sessionDurationMin || 10);
      setConfigMsg(null);
      setEditingConfig(true);
    }
  };

  const openConfigEditor = () => {
    if (!data) return;
    setEditPin(data.state.pin);
    setEditCode(data.accessCode);
    setEditDuration(data.state.sessionDurationMin || 10);
    setConfigMsg(null);
    setEditingConfig((v) => !v);
  };

  const handleSaveRoomConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSavingConfig(true);
    setConfigMsg(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (hostToken) headers["Authorization"] = `Bearer ${hostToken}`;
      const cleanNewPin = editPin.replace(/\D/g, "");
      const cleanCode = editCode.trim().toUpperCase();
      const mins = Math.max(1, Math.min(120, Math.round(Number(editDuration) || 10)));

      const res = await fetch(`/api/rooms/${encodeURIComponent(pin)}/host`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          newPin: cleanNewPin,
          accessCode: cleanCode,
          sessionDurationMin: mins,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setConfigMsg({ type: "err", text: json.error || "Gagal menyimpan pengaturan." });
        return;
      }

      if (json.pin && json.pin !== pin) {
        if (hostToken) {
          localStorage.setItem(`bps_quiz_host_${json.pin}`, hostToken);
        }
        router.replace(`/host/${json.pin}`);
        return;
      }

      setConfigMsg({ type: "ok", text: "PIN, Kode Validator, dan Durasi sesi berhasil diperbarui." });
      setEditingConfig(false);
      await fetchHostData();
    } catch {
      setConfigMsg({ type: "err", text: "Koneksi terputus saat menyimpan pengaturan." });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleReuseInStudio = () => {
    if (!data) return;
    const draftPkg = {
      version: "1.0" as const,
      title: data.state.title,
      subtitle: data.state.subtitle,
      organization: data.state.organization,
      logoDataUrl: data.state.logoDataUrl,
      settings: {
        mode: data.state.mode,
        theme: data.state.theme,
        accessPolicy: data.state.accessPolicy,
        requireUnit: data.state.requireUnit,
        shuffleQuestions: Boolean(data.state.shuffleQuestions),
        shuffleOptions: Boolean(data.state.shuffleOptions),
        showScoreImmediately: data.state.showScoreImmediately ?? true,
        selfPacedTotalTimeSec: data.state.selfPacedTotalTimeSec,
        whitelist: [],
      },
      questions: data.questions,
    };
    localStorage.setItem("bps_quiz_studio_draft_v1", JSON.stringify(draftPkg));
    router.push("/studio");
  };

  const copyInvitePackage = () => {
    if (!data) return;
    const text = [
      `Undangan Sesi ${data.state.organization}: ${data.state.title}`,
      `Portal Peserta: ${window.location.origin}`,
      `PIN Ruangan: ${data.state.pin}`,
      `Kode Validator: ${data.accessCode}`,
    ].join("\n");
    navigator.clipboard.writeText(text);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2500);
  };

  if (error) {
    return (
      <main className="min-h-screen relative flex items-center justify-center p-6">
        <DynamicLuxBackground theme="OBSIDIAN_GOLD" />
        <LuxCard variant="gold" corners className="p-8 max-w-md w-full text-center space-y-4">
          <h1 className="font-display text-2xl font-bold">Akses Host Diperlukan</h1>
          <p className="text-sm text-[var(--text-secondary)]">{error}</p>
          <Link href="/admin/quiz" className="inline-block">
            <LuxButton className="px-6 py-3 text-xs uppercase tracking-[0.14em]">Kembali ke Portal Admin</LuxButton>
          </Link>
        </LuxCard>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="min-h-screen relative flex items-center justify-center p-6 text-sm text-[var(--text-secondary)]">
        <DynamicLuxBackground theme="OBSIDIAN_GOLD" />
        Memuat Host Controller untuk ruangan {pin}...
      </main>
    );
  }

  const { state, accessCode, accessGrantKey, players, totalPlayers, questions, leaderboard, adapter } = data;
  const activeQ = state.currentQuestionIndex >= 0 ? questions[state.currentQuestionIndex] : null;
  const answerPercent =
    totalPlayers > 0 ? Math.min(100, Math.round((state.answeredCount / totalPlayers) * 100)) : 0;

  const primaryActionLabel =
    state.phase === "LOBBY"
      ? `Mulai Kuis Sekarang (${state.sessionDurationMin ?? 10} Menit)`
      : state.phase === "QUESTION"
        ? "Akhiri Sesi Sekarang → Hitung Mundur 10 Detik"
        : state.phase === "LEADERBOARD"
          ? "Mulai Hitung Mundur 10 Detik → Podium"
          : state.phase === "COUNTDOWN"
            ? "Langsung Tampilkan Podium Juara"
            : "Sesi Selesai";

  return (
    <main className="min-h-screen relative pb-16">
      <DynamicLuxBackground theme="OBSIDIAN_GOLD" />

      {/* Top Controller Bar */}
      <header className="sticky top-0 z-30 lux-glass">
        <div className="max-w-7xl mx-auto px-5 h-18 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Link
              href="/admin/quiz"
              className="p-2 rounded-md border border-[var(--border-subtle)] hover:border-[#D4AF37] transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <BrandMark logoDataUrl={state.logoDataUrl} organization={state.organization} size="sm" />
          </div>

          <div className="flex items-center gap-2">
            <LuxButton
              type="button"
              variant="outline"
              onClick={copyInvitePackage}
              className="px-3.5 py-2 text-xs"
            >
              {copiedInvite ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedInvite ? "Undangan Disalin!" : "Salin PIN + Validator"}</span>
            </LuxButton>
            <Link href={`/stage/${state.pin}?k=${encodeURIComponent(accessGrantKey)}`} target="_blank">
              <LuxButton className="px-4 py-2 text-xs uppercase tracking-[0.12em]">
                <Monitor className="w-3.5 h-3.5" />
                <span>Layar Panggung 16:9</span>
                <ExternalLink className="w-3 h-3" />
              </LuxButton>
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-5 pt-6 grid lg:grid-cols-12 gap-6">
        {/* Left & Center: Control Deck */}
        <div className="lg:col-span-8 space-y-6">
          {/* Access Credentials Banner (PIN + Kode Validator) */}
          <LuxCard variant="gold" corners className="p-5">
            <div className="grid sm:grid-cols-2 gap-4 items-center">
              <div className="flex items-center gap-4">
                <div className="w-11 h-11 rounded-md bg-[#D4AF37]/15 border border-[#D4AF37]/35 flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5 text-[#F3DC94]" />
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-[0.22em] text-[var(--text-secondary)] font-semibold">
                    Kredensial Akses Peserta
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-1">
                    <span className="font-mono-num text-xl font-extrabold tracking-[0.14em] text-white whitespace-nowrap">
                      PIN {state.pin}
                    </span>
                    <span className="text-[var(--text-secondary)]">|</span>
                    <span className="font-mono-num text-xl font-extrabold tracking-[0.1em] text-[#F3DC94] whitespace-nowrap">
                      {accessCode}
                    </span>
                    <span className="text-[var(--text-secondary)]">|</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#D4AF37]/15 border border-[#D4AF37]/30 font-mono-num text-sm font-bold text-[#F3DC94] whitespace-nowrap">
                      <Clock className="w-3.5 h-3.5" />
                      {state.sessionDurationMin || 10} Menit
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex flex-col sm:items-end gap-2">
                {state.phase === "LOBBY" ? (
                  <LuxButton
                    type="button"
                    variant="outline"
                    onClick={openConfigEditor}
                    className="px-3.5 py-2 text-xs"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>{editingConfig ? "Tutup Pengaturan" : "Edit PIN, Kode & Waktu"}</span>
                  </LuxButton>
                ) : (
                  <div className="text-xs text-[var(--text-secondary)] sm:text-right">
                    Bagikan <strong className="text-white">PIN</strong> &amp;{" "}
                    <strong className="text-[#F3DC94]">Kode Validator</strong> ini kepada peserta. Tanpa kode ini,
                    pengunjung tidak dapat mengakses sesi.
                  </div>
                )}
              </div>
            </div>

            {state.phase === "LOBBY" && editingConfig && (
              <form
                onSubmit={handleSaveRoomConfig}
                className="mt-4 pt-4 border-t border-[var(--border-subtle)] space-y-3"
              >
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.18em] text-[var(--text-secondary)] mb-1">
                      PIN Ruangan (6 Digit)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={editPin}
                      onChange={(e) => setEditPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="6 digit angka"
                      className="w-full lux-input px-3 py-2 font-mono-num text-sm tracking-[0.16em]"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.18em] text-[var(--text-secondary)] mb-1">
                      Kode Validator
                    </label>
                    <input
                      type="text"
                      maxLength={24}
                      value={editCode}
                      onChange={(e) => setEditCode(e.target.value.toUpperCase())}
                      placeholder="Contoh: DUFAN2026"
                      className="w-full lux-input px-3 py-2 font-mono-num text-sm uppercase tracking-[0.1em]"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.18em] text-[var(--text-secondary)] mb-1">
                      Durasi Sesi (Menit)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={editDuration}
                      onChange={(e) => setEditDuration(Math.max(1, Math.min(120, Number(e.target.value) || 10)))}
                      className="w-full lux-input px-3 py-2 font-mono-num text-sm font-bold"
                      required
                    />
                  </div>
                </div>

                {configMsg && (
                  <div
                    className={`text-xs px-3 py-2 rounded-md border ${
                      configMsg.type === "ok"
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                    }`}
                  >
                    {configMsg.text}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2">
                  <LuxButton
                    type="button"
                    variant="ghost"
                    onClick={() => setEditingConfig(false)}
                    className="px-4 py-2 text-xs"
                  >
                    Batal
                  </LuxButton>
                  <LuxButton
                    type="submit"
                    variant="gold"
                    disabled={savingConfig}
                    className="px-5 py-2 text-xs uppercase tracking-[0.12em]"
                  >
                    {savingConfig ? "Menyimpan..." : "Simpan PIN, Kode & Waktu"}
                  </LuxButton>
                </div>
              </form>
            )}

            {configMsg && !editingConfig && (
              <div
                className={`mt-3 text-xs px-3 py-2 rounded-md border ${
                  configMsg.type === "ok"
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                    : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                }`}
              >
                {configMsg.text}
              </div>
            )}
          </LuxCard>

          {/* Primary Phase Control Card */}
          <LuxCard className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
              <div>
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
                  <span>Fase: {state.phase}</span>
                  <span>•</span>
                  <span>{state.mode === "LIVE" ? "Live Host-Led" : "Self-Paced"}</span>
                </div>
                <h1 className="font-display text-2xl font-bold mt-1">{state.title}</h1>
              </div>

              <div className="flex items-center gap-2">
                <LuxButton
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => sendAction(state.locked ? "UNLOCK_ROOM" : "LOCK_ROOM")}
                  className="px-3 py-2 text-xs"
                >
                  {state.locked ? <Lock className="w-3.5 h-3.5 text-amber-300" /> : <Unlock className="w-3.5 h-3.5" />}
                  <span>{state.locked ? "Room Terkunci" : "Kunci Room"}</span>
                </LuxButton>
                {state.phase !== "PODIUM" && (
                  <LuxButton
                    type="button"
                    variant="danger"
                    disabled={busy}
                    onClick={() => sendAction("END_QUIZ")}
                    className="px-3 py-2 text-xs"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Akhiri</span>
                  </LuxButton>
                )}
              </div>
            </div>

            {/* Alert Banner on Host Controller when Session Time Expires -> 10s Countdown */}
            {state.phase === "COUNTDOWN" && (
              <div className="mb-5 p-4 rounded-md bg-rose-500/15 border border-rose-500/50 flex items-center justify-between gap-4 animate-pulse">
                <div className="flex items-center gap-3">
                  <Lock className="w-5 h-5 text-rose-400 shrink-0" />
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-[0.2em] text-rose-300">
                      WAKTU HABIS! SEMUA PESERTA TERKUNCI
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Menghitung mundur menuju Podium Juara 1-2-3...
                    </div>
                  </div>
                </div>
                <div className="font-mono-num text-3xl font-extrabold text-[#F3DC94] shrink-0">
                  {Math.max(1, remainingSec)}s
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
              <div className="p-4 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">Total Peserta</div>
                <div className="font-mono-num text-2xl font-bold mt-1">{totalPlayers.toLocaleString("id-ID")}</div>
              </div>
              <div className="p-4 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">Progres Soal</div>
                <div className="font-mono-num text-2xl font-bold mt-1 text-[#F3DC94]">
                  {Math.max(0, state.currentQuestionIndex + 1)} / {state.totalQuestions}
                </div>
              </div>
              <div className="p-4 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">Jawaban Masuk</div>
                <div className="font-mono-num text-2xl font-bold mt-1 text-emerald-400">
                  {state.answeredCount.toLocaleString("id-ID")}{" "}
                  <span className="text-xs text-[var(--text-secondary)]">({answerPercent}%)</span>
                </div>
              </div>
              <div className="p-4 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]">
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[#D4AF37]" />
                  <span>Timer Live</span>
                </div>
                <div
                  className={`font-mono-num text-2xl font-bold mt-1 ${
                    state.phaseEndsAt > 0 && remainingSec <= 10 ? "text-rose-400 animate-pulse" : "text-white"
                  }`}
                >
                  {state.phaseEndsAt > 0 ? formatCountdownSec(remainingSec) : "—"}
                </div>
              </div>
            </div>

            {state.mode === "LIVE" && (
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] mb-4">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoReveal}
                    onChange={(e) => setAutoReveal(e.target.checked)}
                    className="accent-[#D4AF37]"
                  />
                  <span>Auto-Reveal otomatis saat timer soal mencapai 0 detik</span>
                </label>
              </div>
            )}

            {state.phase !== "PODIUM" ? (
              <LuxButton
                type="button"
                disabled={busy}
                onClick={() => sendAction(state.phase === "LOBBY" ? "START_QUIZ" : "NEXT_PHASE")}
                className="w-full py-4 px-6 text-sm uppercase tracking-[0.14em]"
              >
                {state.phase === "LOBBY" ? <Play className="w-4 h-4" /> : <SkipForward className="w-4 h-4" />}
                <span>{primaryActionLabel}</span>
              </LuxButton>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-3">
                  <LuxButton
                    type="button"
                    disabled={exporting}
                    onClick={() => handleExport("xlsx")}
                    className="flex-1 py-4 px-6 text-xs uppercase tracking-[0.14em]"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>{exporting ? "Menyiapkan Excel..." : "Unduh Laporan Lengkap (.XLSX — 3 Sheet)"}</span>
                  </LuxButton>
                  <LuxButton
                    type="button"
                    variant="outline"
                    disabled={exporting}
                    onClick={() => handleExport("csv")}
                    className="py-4 px-5 text-xs uppercase tracking-[0.14em]"
                  >
                    <Download className="w-4 h-4" />
                    <span>CSV</span>
                  </LuxButton>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  <LuxButton
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={handleRestartRoom}
                    className="py-3.5 px-5 text-xs uppercase tracking-[0.14em] border-[#D4AF37]/50 text-[#F3DC94]"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Mulai Ulang Sesi (Reset 0 Peserta)</span>
                  </LuxButton>
                  <LuxButton
                    type="button"
                    variant="ghost"
                    onClick={handleReuseInStudio}
                    className="py-3.5 px-5 text-xs uppercase tracking-[0.14em]"
                  >
                    <Layers className="w-4 h-4 text-[#D4AF37]" />
                    <span>Gunakan Ulang / Edit di Studio</span>
                  </LuxButton>
                </div>
              </div>
            )}
          </LuxCard>

          {/* Active Question Preview */}
          {activeQ && (
            <LuxCard className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
                  Preview Host — Soal #{state.currentQuestionIndex + 1}
                </span>
                <span className="text-xs font-mono-num text-[var(--text-secondary)]">
                  {activeQ.timeLimitSec}s • {activeQ.points} pts
                </span>
              </div>
              <p className="font-display font-bold text-lg">{activeQ.prompt}</p>
              {activeQ.options.length > 0 ? (
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {activeQ.options.map((opt) => {
                    const isCorrect = activeQ.correctOptionIds.includes(opt.id);
                    return (
                      <div
                        key={opt.id}
                        className={`p-3 rounded-md border text-sm flex items-center gap-2.5 ${
                          isCorrect
                            ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                            : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70"
                        }`}
                      >
                        <span className="font-mono-num font-bold">{opt.id}.</span>
                        <span>{opt.text}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-sm text-emerald-300">
                  Kunci Isian: {activeQ.acceptedTexts?.join(" / ")}
                </div>
              )}
            </LuxCard>
          )}

          {/* Question Navigator */}
          <LuxCard className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Daftar Soal ({questions.length})</h2>
              <div className="flex items-center gap-2">
                <Link href={`/studio?editPin=${state.pin}`}>
                  <LuxButton type="button" variant="outline" className="px-3 py-1.5 text-xs">
                    <Edit3 className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Edit Soal</span>
                  </LuxButton>
                </Link>
                <LuxButton
                  type="button"
                  variant="outline"
                  disabled={exporting}
                  onClick={() => handleExport("xlsx")}
                  className="px-3 py-1.5 text-xs"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Ekspor Excel</span>
                </LuxButton>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {questions.map((q, idx) => (
                <button
                  key={q.id}
                  type="button"
                  disabled={busy || state.mode === "SELF_PACED"}
                  onClick={() => sendAction("JUMP_QUESTION", { questionIndex: idx })}
                  className={`text-left p-3 rounded-md border text-xs transition flex items-start gap-2.5 cursor-pointer disabled:cursor-default ${
                    idx === state.currentQuestionIndex
                      ? "border-[#D4AF37] bg-[#D4AF37]/10"
                      : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 hover:border-white/25"
                  }`}
                >
                  <span className="font-mono-num font-bold text-[#D4AF37]">#{idx + 1}</span>
                  <span className="line-clamp-2 text-[var(--text-primary)]">{q.prompt}</span>
                </button>
              ))}
            </div>
          </LuxCard>
        </div>

        {/* Right Column: Leaderboard & Roster */}
        <div className="lg:col-span-4 space-y-6">
          <LuxCard className="p-5 space-y-3">
            <h2 className="font-display font-bold text-base">Top Klasemen Live</h2>
            {leaderboard.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">Belum ada skor tercatat.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {leaderboard.slice(0, 10).map((entry) => (
                  <div
                    key={entry.playerId}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono-num font-bold text-[#D4AF37] w-5">#{entry.rank}</span>
                      <div className="truncate">
                        <div className="font-semibold truncate">{entry.name}</div>
                        {entry.unit && (
                          <div className="text-[10px] text-[var(--text-secondary)] truncate">{entry.unit}</div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono-num">
                      <div className="font-bold text-[#F3DC94]">{entry.score.toLocaleString("id-ID")}</div>
                      <div className="text-[10px] text-sky-300">{formatDurationMs(entry.totalResponseMs)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </LuxCard>

          <LuxCard className="p-5 space-y-3">
            <h2 className="font-display font-bold text-base inline-flex items-center gap-2">
              <Users className="w-4 h-4 text-[#D4AF37]" />
              <span>Peserta ({totalPlayers.toLocaleString("id-ID")})</span>
            </h2>
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {players.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Menunggu peserta bergabung dengan PIN <strong className="text-white">{state.pin}</strong> &amp;
                  Kode <strong className="text-[#F3DC94]">{accessCode}</strong>...
                </p>
              ) : (
                players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{p.name}</div>
                      <div className="text-[10px] text-[#F3DC94]/80 truncate">{p.email}</div>
                      <div className="text-[10px] text-[var(--text-secondary)] truncate">
                        {p.unit || "-"} {p.identifier ? `• ${p.identifier}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      title="Keluarkan peserta"
                      onClick={() => sendAction("KICK_PLAYER", { playerId: p.id })}
                      className="p-1.5 rounded-sm text-rose-400 hover:bg-rose-500/15 transition cursor-pointer shrink-0"
                    >
                      <UserX className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </LuxCard>
        </div>
      </div>
    </main>
  );
}
