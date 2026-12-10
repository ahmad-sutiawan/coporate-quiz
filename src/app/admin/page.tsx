"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ExternalLink,
  KeyRound,
  Layers,
  LogOut,
  Monitor,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxButton, LuxCard } from "@/components/LuxPrimitives";
import { QUIZ_PRESETS } from "@/data/presets";
import type { ActiveRoomSummary } from "@/types/quiz";

export default function AdminDashboardPage() {
  const router = useRouter();
  const [username, setUsername] = useState<string>("admin");
  const [customPin, setCustomPin] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [sessionDurationMin, setSessionDurationMin] = useState(10);
  const [activeRooms, setActiveRooms] = useState<ActiveRoomSummary[]>([]);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.username) setUsername(data.username);
      })
      .catch(() => {});

    const loadRooms = () => {
      fetch("/api/admin/rooms")
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (Array.isArray(data?.rooms)) setActiveRooms(data.rooms);
        })
        .catch(() => {});
    };
    loadRooms();
    const id = setInterval(loadRooms, 5000);
    return () => clearInterval(id);
  }, []);

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  const handleQuickLaunch = async (presetId: string) => {
    const preset = QUIZ_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setLaunchingId(presetId);
    setError(null);
    try {
      const payload = structuredClone(preset.pkg);
      payload.settings.sessionDurationMin = Math.max(1, Math.min(120, sessionDurationMin || 10));
      if (/^\d{6}$/.test(customPin.trim())) {
        payload.settings.customPin = customPin.trim();
      }
      if (customCode.trim().length >= 3) {
        payload.settings.accessCode = customCode.trim().toUpperCase();
      }
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quiz: payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal meluncurkan sesi.");
        setLaunchingId(null);
        return;
      }
      localStorage.setItem(`bps_quiz_host_${data.pin}`, data.hostToken);
      router.push(`/host/${data.pin}`);
    } catch {
      setError("Koneksi terputus.");
      setLaunchingId(null);
    }
  };

  return (
    <main className="min-h-screen relative flex flex-col">
      <DynamicLuxBackground theme="OBSIDIAN_GOLD" />

      {/* Admin Navigation Bar */}
      <header className="w-full lux-glass sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 h-18 flex items-center justify-between gap-4">
          <BrandMark organization="BPS QUIZ" subtitle="Admin Command Center" />

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-sm border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#F3DC94] text-xs font-mono-num">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{username}</span>
            </span>
            <Link
              href="/"
              target="_blank"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs text-[var(--text-secondary)] hover:text-white border border-[var(--border-subtle)] transition"
            >
              <span>Dashboard Peserta</span>
              <ExternalLink className="w-3 h-3" />
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold border border-rose-500/35 text-rose-300 hover:bg-rose-500/15 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <section className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 space-y-10">
        {/* Top Action Hero */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="grid lg:grid-cols-12 gap-6 items-stretch"
        >
          <LuxCard variant="gold" corners className="lg:col-span-8 p-8 flex flex-col justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-sm bg-[#D4AF37]/15 text-[#F3DC94] text-[10.5px] font-semibold uppercase tracking-[0.22em]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Executive Session Orchestration</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
                Kendali Penuh Sesi{" "}
                <span className="font-editorial italic lux-gold-text">BPS QUIZ</span>
              </h1>
              <p className="text-sm text-[var(--text-secondary)] max-w-xl leading-relaxed">
                Rancang kuis custom di Studio (Import Excel/CSV/JSON + Logo Instansi), terbitkan{" "}
                <strong className="text-white">PIN + Kode Validator</strong> unik, dan pimpin hingga
                2.000+ peserta secara realtime tanpa lag.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link href="/studio">
                <LuxButton className="px-6 py-3.5 text-xs uppercase tracking-[0.16em]">
                  <Layers className="w-4 h-4" />
                  <span>Buka Quiz Studio (Custom / Excel)</span>
                </LuxButton>
              </Link>
            </div>
          </LuxCard>

          {/* Validator Code Customizer Card */}
          <LuxCard className="lg:col-span-4 p-7 flex flex-col justify-between space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
                <KeyRound className="w-4 h-4" />
                <span>Kode Validator Cepat</span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Opsional: Tentukan Kode Validator custom sebelum meluncurkan preset di bawah. Jika
                dikosongkan, sistem menerbitkan kode acak aman (<span className="font-mono-num">BPS-XXXXXX</span>).
              </p>
            </div>
            <div className="space-y-2.5">
              <div>
                <label className="block text-[10px] uppercase tracking-[0.18em] text-[var(--text-secondary)] mb-1">
                  Custom PIN 6 Digit (Opsional)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={customPin}
                  onChange={(e) => setCustomPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="Kosongkan = Auto 6 Digit"
                  className="w-full lux-input px-3.5 py-2.5 font-mono-num text-sm tracking-[0.22em]"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.18em] text-[var(--text-secondary)] mb-1">
                  Kode Validator (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                  placeholder="Kosongkan = Auto (BPS-XXXXXX)"
                  className="w-full lux-input px-3.5 py-2.5 font-mono-num text-sm tracking-[0.14em] uppercase"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.18em] text-[#D4AF37] mb-1">
                  Durasi Sesi Kuis (Menit)
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={sessionDurationMin}
                  onChange={(e) => setSessionDurationMin(Math.max(1, Math.min(120, Number(e.target.value) || 10)))}
                  className="w-full lux-input px-3.5 py-2.5 font-mono-num text-sm font-bold"
                />
              </div>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-emerald-400" />
              <span>Hanya peserta dengan Kode ini yang bisa masuk</span>
            </div>
          </LuxCard>
        </motion.div>

        {error && (
          <div className="px-4 py-3 rounded-md bg-rose-500/10 border border-rose-500/35 text-rose-300 text-sm">
            {error}
          </div>
        )}

        {/* Active Live Rooms Panel */}
        {activeRooms.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-end justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <span className="text-[10.5px] uppercase tracking-[0.24em] text-emerald-400 font-semibold inline-flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                  <span>Live Sessions</span>
                </span>
                <h2 className="font-display text-2xl font-bold mt-0.5">Ruangan Aktif Saat Ini</h2>
              </div>
              <span className="text-xs font-mono-num text-[var(--text-secondary)]">
                {activeRooms.length} Aktif
              </span>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {activeRooms.map((room) => (
                <LuxCard key={room.pin} variant="gold" className="p-5 flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-[11px] font-mono-num">
                        <span className="px-2 py-0.5 rounded-sm bg-[#D4AF37]/15 text-[#F3DC94] font-bold">
                          PIN {room.pin}
                        </span>
                        <span className="px-2 py-0.5 rounded-sm border border-[#D4AF37]/30 text-[#F3DC94]">
                          {room.accessCode}
                        </span>
                        <span className="text-[var(--text-secondary)]">{room.phase}</span>
                      </div>
                      <h3 className="font-display font-bold text-base mt-2">{room.title}</h3>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-emerald-500/10 text-emerald-400 font-mono-num text-xs font-bold shrink-0">
                      <Users className="w-3.5 h-3.5" />
                      {room.playerCount}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link href={`/host/${room.pin}`} className="flex-1">
                      <LuxButton className="w-full py-2 text-xs uppercase tracking-[0.12em]">
                        Buka Host Controller
                      </LuxButton>
                    </Link>
                    <Link href={`/stage/${room.pin}?k=${encodeURIComponent(room.accessGrantKey)}`} target="_blank">
                      <LuxButton variant="outline" className="py-2 px-3 text-xs">
                        <Monitor className="w-3.5 h-3.5" />
                        <span>Stage</span>
                      </LuxButton>
                    </Link>
                  </div>
                </LuxCard>
              ))}
            </div>
          </div>
        )}

        {/* Preset Launchers */}
        <div className="space-y-5">
          <div className="flex items-end justify-between border-b border-[var(--border-subtle)] pb-3">
            <div>
              <span className="text-[10.5px] uppercase tracking-[0.24em] text-[#D4AF37] font-semibold">
                Instant Deployment
              </span>
              <h2 className="font-display text-2xl font-bold mt-0.5">Paket Preset Siap Luncur</h2>
            </div>
            <span className="text-xs text-[var(--text-secondary)] font-mono-num">
              {QUIZ_PRESETS.length} Templates
            </span>
          </div>

          <div className="grid md:grid-cols-3 gap-5">
            {QUIZ_PRESETS.map((preset, idx) => (
              <motion.div
                key={preset.id}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.08 }}
              >
                <LuxCard className="p-6 h-full flex flex-col justify-between gap-6">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="px-2.5 py-1 rounded-sm text-[10.5px] uppercase tracking-[0.14em] font-semibold bg-[#D4AF37]/15 text-[#F3DC94] border border-[#D4AF37]/25">
                        {preset.badge}
                      </span>
                      <span className="text-[11px] font-mono-num text-[var(--text-secondary)]">
                        {preset.pkg.questions.length} Soal • {preset.pkg.settings.mode === "LIVE" ? "Live" : "Self-Paced"}
                      </span>
                    </div>
                    <h3 className="font-display font-bold text-lg leading-snug">{preset.pkg.title}</h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">
                      {preset.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <LuxButton
                      type="button"
                      disabled={launchingId !== null}
                      onClick={() => handleQuickLaunch(preset.id)}
                      className="flex-1 py-2.5 px-4 text-xs uppercase tracking-[0.12em]"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{launchingId === preset.id ? "Menyiapkan..." : "Luncurkan"}</span>
                    </LuxButton>
                    <Link href={`/studio?preset=${preset.id}`}>
                      <LuxButton variant="outline" className="py-2.5 px-3.5 text-xs">
                        Edit
                      </LuxButton>
                    </Link>
                  </div>
                </LuxCard>
              </motion.div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
