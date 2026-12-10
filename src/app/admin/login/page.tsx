"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, KeyRound, Lock, Shield, User } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxButton, LuxCard } from "@/components/LuxPrimitives";

function AdminLoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/admin";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Login gagal.");
        setLoading(false);
        return;
      }
      router.push(nextPath.startsWith("/") ? nextPath : "/admin");
      router.refresh();
    } catch {
      setError("Gagal terhubung ke server.");
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen relative flex flex-col justify-between p-6">
      <DynamicLuxBackground theme="OBSIDIAN_GOLD" />

      <header className="max-w-6xl w-full mx-auto flex items-center justify-between">
        <BrandMark organization="BPS QUIZ" subtitle="Admin Command Portal" />
        <Link
          href="/"
          className="text-xs uppercase tracking-[0.18em] text-[var(--text-secondary)] hover:text-[#F3DC94] transition"
        >
          ← Gerbang Peserta
        </Link>
      </header>

      <section className="flex-1 flex items-center justify-center py-10">
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-md w-full"
        >
          <LuxCard variant="gold" corners className="p-8 sm:p-10 space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="text-[10.5px] uppercase tracking-[0.26em] text-[#D4AF37] font-semibold">
                  Restricted Authority
                </span>
                <h1 className="font-display text-2xl font-bold mt-1">Login Portal Admin</h1>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Akses khusus Panitia &amp; Host untuk mengelola kuis dan menerbitkan Kode Validator.
                </p>
              </div>
              <div className="w-11 h-11 rounded-md border border-[#D4AF37]/35 bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5 text-[#F3DC94]" />
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-[11px] uppercase tracking-[0.18em] text-[var(--text-secondary)] font-semibold mb-1.5 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Username Admin</span>
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full lux-input px-4 py-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.18em] text-[var(--text-secondary)] font-semibold mb-1.5 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Password</span>
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full lux-input px-4 py-3 text-sm"
                />
              </div>

              {error && (
                <div className="px-4 py-3 rounded-md bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs">
                  {error}
                </div>
              )}

              <LuxButton
                type="submit"
                disabled={loading}
                className="w-full py-3.5 text-xs uppercase tracking-[0.18em]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{loading ? "Memverifikasi..." : "Masuk Command Center"}</span>
                <ArrowRight className="w-4 h-4" />
              </LuxButton>
            </form>

            <div className="pt-4 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] flex items-center justify-between">
              <span>HttpOnly HMAC-SHA256 Session</span>
              <span className="font-mono-num">24h TTL</span>
            </div>
          </LuxCard>
        </motion.div>
      </section>

      <footer className="text-center text-[11px] text-[var(--text-secondary)]">
        BPS QUIZ • Separate Admin Authority Portal
      </footer>
    </main>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#06080D]" />}>
      <AdminLoginInner />
    </Suspense>
  );
}
