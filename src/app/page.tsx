"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, KeyRound, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxButton, LuxCard } from "@/components/LuxPrimitives";

export default function VisitorGatePage() {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleVerifyAndEnter = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPin = pin.replace(/\D/g, "");
    const cleanedCode = accessCode.trim().toUpperCase();

    if (cleanedPin.length !== 6) {
      setError("Masukkan 6 digit PIN Ruangan yang valid.");
      return;
    }
    if (cleanedCode.length < 3) {
      setError("Masukkan Kode Validator resmi dari Admin / Panitia.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(cleanedPin)}/verify-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessCode: cleanedCode }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "PIN Ruangan atau Kode Validator tidak valid.");
        setLoading(false);
        return;
      }

      localStorage.setItem(`bps_quiz_grant_${cleanedPin}`, data.accessGrantKey);
      router.push(`/play/${cleanedPin}`);
    } catch {
      setError("Gagal terhubung ke server. Periksa koneksi Anda.");
      setLoading(false);
    }
  };

  return (
    <main className="min-h-[100dvh] relative flex flex-col justify-between overflow-hidden">
      <DynamicLuxBackground theme="OBSIDIAN_GOLD" intensity="subtle" />

      {/* Minimalist Executive Header */}
      <header className="w-full lux-glass sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 sm:h-18 flex items-center justify-between">
          <BrandMark organization="BPS QUIZ" subtitle="Private Access Portal" size="sm" />
          <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.2em] text-[var(--text-secondary)]">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="hidden sm:inline">Realtime Engine Active</span>
          </div>
        </div>
      </header>

      {/* Centerpiece Exclusive Visitor Gate — Form FIRST on Mobile (above the fold!) */}
      <section className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-12 flex items-center">
        <div className="w-full grid lg:grid-cols-12 gap-8 lg:gap-16 items-center">
          {/* Left Editorial Statement (Below form on mobile, Left on desktop) */}
          <motion.div
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            className="order-2 lg:order-1 lg:col-span-6 space-y-6"
          >
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-sm border border-[#D4AF37]/35 bg-[#D4AF37]/[0.07] text-[#F3DC94] text-[10.5px] font-semibold uppercase tracking-[0.26em]">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Invitation-Only Executive Arena</span>
            </div>

            <div className="space-y-3">
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-bold tracking-[-0.025em] leading-[1.06]">
                Akses Eksklusif{" "}
                <span className="font-editorial italic font-semibold lux-gold-text text-[1.12em]">
                  BPS QUIZ
                </span>
              </h1>
              <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-lg leading-relaxed">
                Gerbang partisipasi resmi untuk kompetisi, rapat pimpinan, dan asesmen interaktif.
                Masukkan <strong className="text-[var(--text-primary)]">PIN Ruangan</strong> serta{" "}
                <strong className="text-[var(--text-primary)]">Kode Validator</strong> yang dibagikan
                oleh Admin acara Anda untuk memasuki arena.
              </p>
            </div>

            {/* Subtle Architectural Trust Strip */}
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-[var(--border-subtle)] max-w-lg">
              <div>
                <div className="font-mono-num text-xl font-bold text-[#F3DC94]">2.000+</div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-[var(--text-secondary)] mt-0.5">
                  Concurrent Live
                </div>
              </div>
              <div className="border-l border-[var(--border-subtle)] pl-4">
                <div className="font-mono-num text-xl font-bold text-[#F3DC94]">&lt; 80ms</div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-[var(--text-secondary)] mt-0.5">
                  Realtime Sync
                </div>
              </div>
              <div className="border-l border-[var(--border-subtle)] pl-4">
                <div className="font-mono-num text-xl font-bold text-emerald-400">HMAC</div>
                <div className="text-[11px] uppercase tracking-[0.14em] text-[var(--text-secondary)] mt-0.5">
                  Verified Access
                </div>
              </div>
            </div>
          </motion.div>

          {/* Right: Precision Validator Access Vault (First on Mobile!) */}
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
            className="order-1 lg:order-2 lg:col-span-6"
          >
            <LuxCard variant="gold" corners className="p-6 sm:p-10">
              <div className="flex items-start justify-between gap-4 mb-8">
                <div>
                  <div className="text-[10.5px] uppercase tracking-[0.26em] text-[#D4AF37] font-semibold">
                    Visitor Verification
                  </div>
                  <h2 className="font-display text-2xl font-bold tracking-tight mt-1">
                    Validasi Akses Peserta
                  </h2>
                </div>
                <div className="w-11 h-11 rounded-md border border-[#D4AF37]/35 bg-[#D4AF37]/10 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-[#F3DC94]" />
                </div>
              </div>

              <form onSubmit={handleVerifyAndEnter} className="space-y-5">
                {/* PIN Input */}
                <div>
                  <label
                    htmlFor="visitor-pin"
                    className="block text-[11px] uppercase tracking-[0.18em] text-[var(--text-secondary)] font-semibold mb-2"
                  >
                    1. PIN Ruangan (6 Digit)
                  </label>
                  <input
                    id="visitor-pin"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value.replace(/\D/g, "").slice(0, 6));
                      setError(null);
                    }}
                    placeholder="000000"
                    className="w-full lux-input text-center font-mono-num text-3xl tracking-[0.42em] font-bold py-4 px-4 placeholder:text-slate-700"
                  />
                </div>

                {/* Validator Code Input */}
                <div>
                  <label
                    htmlFor="visitor-code"
                    className="block text-[11px] uppercase tracking-[0.18em] text-[var(--text-secondary)] font-semibold mb-2 flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>2. Kode Validator Sesi</span>
                  </label>
                  <input
                    id="visitor-code"
                    type="text"
                    required
                    maxLength={32}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    value={accessCode}
                    onChange={(e) => {
                      setAccessCode(e.target.value.toUpperCase());
                      setError(null);
                    }}
                    placeholder="Contoh: BPS-7X4K2M"
                    className="w-full lux-input text-center font-mono-num text-base sm:text-lg tracking-[0.2em] font-semibold py-3.5 px-4 uppercase placeholder:text-slate-700 placeholder:tracking-normal"
                  />
                </div>

                <AnimatePresence mode="wait">
                  {error && (
                    <motion.div
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      className="px-4 py-3 rounded-md bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs leading-relaxed"
                    >
                      {error}
                    </motion.div>
                  )}
                </AnimatePresence>

                <LuxButton
                  type="submit"
                  disabled={loading}
                  className="w-full py-4 px-6 text-sm uppercase tracking-[0.16em]"
                >
                  <span>{loading ? "Memverifikasi Akses..." : "Verifikasi & Masuk Arena"}</span>
                  <ArrowRight className="w-4 h-4" />
                </LuxButton>
              </form>

              <div className="mt-7 pt-5 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Terkunci tanpa Kode Validator</span>
                </span>
                <span className="font-mono-num">BPS QUIZ v2.0</span>
              </div>
            </LuxCard>
          </motion.div>
        </div>
      </section>

      {/* Discreet Footer with Separate Admin Portal Entry */}
      <footer className="border-t border-[var(--border-subtle)] py-4 pb-safe">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
          <span>BPS QUIZ • Corporate Lux Realtime Assessment Engine</span>
          <Link
            href="/admin/login"
            className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[var(--text-secondary)] hover:text-[#F3DC94] transition"
          >
            <Lock className="w-3 h-3" />
            <span>Portal Admin</span>
          </Link>
        </div>
      </footer>
    </main>
  );
}
