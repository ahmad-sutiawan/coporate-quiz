"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Gift,
  LogOut,
  Radio,
  ShieldCheck,
  Sparkles,
  Trophy,
  Zap,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { loadWheelState } from "@/lib/wheel";

export default function AdminPortalHubPage() {
  const router = useRouter();
  const [username, setUsername] = useState<string>("admin");
  const [activeRoomCount, setActiveRoomCount] = useState<number>(0);
  const [wheelTotalCount, setWheelTotalCount] = useState<number>(8);
  const [wheelActiveCount, setWheelActiveCount] = useState<number>(8);
  const [wheelTemplateCount, setWheelTemplateCount] = useState<number>(0);

  useEffect(() => {
    fetch("/api/admin/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.username) setUsername(data.username);
      })
      .catch(() => {});

    fetch("/api/admin/rooms")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.rooms)) setActiveRoomCount(data.rooms.length);
      })
      .catch(() => {});

    fetch("/api/admin/wheel/live")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.state?.participants) {
          const parts = data.state.participants as Array<{ enabled: boolean; tickets: number }>;
          const autoRm = Boolean(data.state.settings?.autoRemoveWinner);
          const activeParts = parts.filter((p) => p.enabled && (!autoRm || p.tickets > 0));
          setWheelTotalCount(parts.length);
          setWheelActiveCount(activeParts.length);
          return;
        }
        const ws = loadWheelState();
        const activeParts = ws.participants.filter(
          (p) => p.enabled && (!ws.settings.autoRemoveWinner || p.tickets > 0)
        );
        setWheelTotalCount(ws.participants.length);
        setWheelActiveCount(activeParts.length);
      })
      .catch(() => {
        try {
          const ws = loadWheelState();
          const activeParts = ws.participants.filter(
            (p) => p.enabled && (!ws.settings.autoRemoveWinner || p.tickets > 0)
          );
          setWheelTotalCount(ws.participants.length);
          setWheelActiveCount(activeParts.length);
        } catch {
          // Ignore
        }
      });

    fetch("/api/admin/wheel/templates")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.templates)) setWheelTemplateCount(data.templates.length);
      })
      .catch(() => {});
  }, []);

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  return (
    <main className="min-h-screen relative flex flex-col">
      <DynamicLuxBackground theme="OBSIDIAN_GOLD" />

      {/* Minimal Executive Top Bar */}
      <header className="w-full lux-glass sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-6 h-18 flex items-center justify-between gap-4">
          <BrandMark organization="BPS PORTAL" subtitle="Executive Admin Suite" />

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-sm border border-[#D4AF37]/30 bg-[#D4AF37]/10 text-[#F3DC94] text-xs font-mono-num">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{username}</span>
            </span>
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

      {/* Centered 2-Card Interactive Launcher */}
      <section className="relative z-10 flex-1 flex flex-col items-center justify-center max-w-5xl w-full mx-auto px-6 py-12">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="text-center mb-10"
        >
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-sm bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[10.5px] uppercase tracking-[0.26em] text-[#F3DC94] font-semibold mb-4">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Pilih Modul Aplikasi</span>
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight">
            Admin <span className="lux-gold-text">Command Portal</span>
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-2.5 max-w-xl mx-auto">
            Pilih aplikasi yang ingin Anda kelola dan tampilkan untuk acara hari ini.
          </p>
        </motion.div>

        <div className="grid md:grid-cols-2 gap-6 sm:gap-8 w-full">
          {/* CARD 1: BPS QUIZ */}
          <motion.div
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            whileHover={{ y: -8, scale: 1.015 }}
            whileTap={{ scale: 0.99 }}
          >
            <Link href="/admin/quiz" className="block h-full group">
              <div className="relative h-full rounded-xl p-8 sm:p-9 bg-gradient-to-br from-[#0F172A]/95 via-[#0A0F1D]/95 to-[#060912]/95 border border-[#D4AF37]/35 group-hover:border-[#F3DC94] transition-all duration-300 shadow-[0_24px_65px_rgba(0,0,0,0.6)] group-hover:shadow-[0_28px_80px_rgba(212,175,55,0.2)] overflow-hidden flex flex-col justify-between min-h-[340px]">
                {/* Animated ambient shimmer */}
                <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-[#D4AF37]/15 blur-3xl group-hover:bg-[#D4AF37]/25 group-hover:scale-125 transition-all duration-500" />
                <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#F3DC94]/80 to-transparent opacity-60 group-hover:opacity-100 transition-opacity" />

                <div>
                  <div className="flex items-center justify-between gap-3 mb-7">
                    <div className="w-16 h-16 rounded-xl lux-gold-gradient flex items-center justify-center shadow-[0_10px_30px_rgba(212,175,55,0.35)] group-hover:rotate-6 transition-transform duration-300">
                      <Trophy className="w-8 h-8 text-[#06080D]" />
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 text-[11px] font-mono-num font-semibold">
                      <Radio className="w-3 h-3 animate-pulse" />
                      {activeRoomCount} Ruang Aktif
                    </span>
                  </div>

                  <div className="text-[10.5px] uppercase tracking-[0.26em] text-[#D4AF37] font-bold">
                    Modul 01 • Realtime Assessment
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold mt-2 group-hover:text-[#F3DC94] transition-colors">
                    BPS QUIZ
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)] mt-3 leading-relaxed">
                    Kelola kuis realtime hingga 2.000 peserta, klasemen saling salip live, timer sesi global,
                    podium juara 1–3 dengan musik &amp; ekspor laporan Excel.
                  </p>
                </div>

                <div className="mt-8 pt-5 border-t border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono-num text-[var(--text-secondary)]">
                    <Zap className="w-3.5 h-3.5 text-[#D4AF37]" />
                    Studio Soal • Host • Stage
                  </span>
                  <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#F3DC94] group-hover:translate-x-1 transition-transform">
                    Masuk Quiz
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </div>
            </Link>
          </motion.div>

          {/* CARD 2: SPINNING WHEEL UNDIAN HADIAH */}
          <motion.div
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.18 }}
            whileHover={{ y: -8, scale: 1.015 }}
            whileTap={{ scale: 0.99 }}
          >
            <Link href="/admin/wheel" className="block h-full group">
              <div className="relative h-full rounded-xl p-8 sm:p-9 bg-gradient-to-br from-[#0F1C2E]/95 via-[#0A111F]/95 to-[#060912]/95 border border-emerald-400/35 group-hover:border-emerald-300 transition-all duration-300 shadow-[0_24px_65px_rgba(0,0,0,0.6)] group-hover:shadow-[0_28px_80px_rgba(16,185,129,0.2)] overflow-hidden flex flex-col justify-between min-h-[340px]">
                {/* Animated ambient shimmer */}
                <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-emerald-500/15 blur-3xl group-hover:bg-emerald-400/25 group-hover:scale-125 transition-all duration-500" />
                <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-300/80 to-transparent opacity-60 group-hover:opacity-100 transition-opacity" />

                <div>
                  <div className="flex items-center justify-between gap-3 mb-7">
                    <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-emerald-300 via-emerald-500 to-teal-700 flex items-center justify-center shadow-[0_10px_30px_rgba(16,185,129,0.35)] group-hover:rotate-180 transition-transform duration-700">
                      <Gift className="w-8 h-8 text-[#04100D]" />
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm bg-[#D4AF37]/12 border border-[#D4AF37]/35 text-[#F3DC94] text-[11px] font-mono-num font-semibold">
                      {wheelTotalCount} Peserta • {wheelActiveCount} Aktif
                    </span>
                  </div>

                  <div className="text-[10.5px] uppercase tracking-[0.26em] text-emerald-300 font-bold">
                    Modul 02 • Interactive Lucky Draw
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold mt-2 group-hover:text-emerald-300 transition-colors">
                    SPINNING WHEEL
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)] mt-3 leading-relaxed">
                    Roda undian peserta High-DPI dengan copas massal &amp; import Excel, sortir A–Z, efek
                    suara klik segmen, confetti, mode proyektor layar penuh &amp; ekspor riwayat pemenang.
                  </p>
                </div>

                <div className="mt-8 pt-5 border-t border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono-num text-[var(--text-secondary)]">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                    Admin • Stage Sync • {wheelTemplateCount} Template
                  </span>
                  <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-emerald-300 group-hover:translate-x-1 transition-transform">
                    Masuk Undian
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </div>
            </Link>
          </motion.div>
        </div>
      </section>
    </main>
  );
}
