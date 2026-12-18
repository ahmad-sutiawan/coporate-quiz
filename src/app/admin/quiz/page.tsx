"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Edit3,
  ExternalLink,
  KeyRound,
  Layers,
  LogOut,
  Monitor,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxButton, LuxCard } from "@/components/LuxPrimitives";
import { QUIZ_PRESETS } from "@/data/presets";
import type { ActiveRoomSummary, AdminUserPublic } from "@/types/quiz";

const HIDDEN_PRESETS_KEY = "bps_quiz_hidden_presets_v1";

export default function AdminDashboardPage() {
  const router = useRouter();
  const [username, setUsername] = useState<string>("admin");
  const [customPin, setCustomPin] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [sessionDurationMin, setSessionDurationMin] = useState(10);
  const [activeRooms, setActiveRooms] = useState<ActiveRoomSummary[]>([]);
  const [hiddenPresetIds, setHiddenPresetIds] = useState<string[]>([]);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState<ActiveRoomSummary | null>(null);
  const [deletingRoom, setDeletingRoom] = useState(false);

  // Admin Account Management state
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [adminUsers, setAdminUsers] = useState<AdminUserPublic[]>([]);
  const [newAdminUsername, setNewAdminUsername] = useState("");
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [adminSaving, setAdminSaving] = useState(false);
  const [adminMsg, setAdminMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadAdminUsers = async () => {
    try {
      const r = await fetch("/api/admin/users");
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d.users)) setAdminUsers(d.users);
      }
    } catch {
      // Ignore
    }
  };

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
    loadAdminUsers();
    try {
      const savedHidden = localStorage.getItem(HIDDEN_PRESETS_KEY);
      if (savedHidden) {
        const parsed = JSON.parse(savedHidden);
        if (Array.isArray(parsed)) setHiddenPresetIds(parsed);
      }
    } catch {
      // Ignore
    }
    const id = setInterval(loadRooms, 5000);
    return () => clearInterval(id);
  }, []);

  const visiblePresets = QUIZ_PRESETS.filter((p) => !hiddenPresetIds.includes(p.id));

  const handleDeletePreset = (presetId: string, title: string) => {
    if (!window.confirm(`Hapus template "${title}" dari daftar?`)) return;
    const next = Array.from(new Set([...hiddenPresetIds, presetId]));
    setHiddenPresetIds(next);
    localStorage.setItem(HIDDEN_PRESETS_KEY, JSON.stringify(next));
  };

  const handleRestorePresets = () => {
    setHiddenPresetIds([]);
    localStorage.removeItem(HIDDEN_PRESETS_KEY);
  };

  const handleConfirmDeleteRoom = async () => {
    if (!confirmDeleteRoom) return;
    setDeletingRoom(true);
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(confirmDeleteRoom.pin)}/host`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Gagal menghapus ruangan.");
        return;
      }
      setActiveRooms((prev) => prev.filter((r) => r.pin !== confirmDeleteRoom.pin));
      setConfirmDeleteRoom(null);
    } catch {
      setError("Koneksi terputus saat menghapus ruangan.");
    } finally {
      setDeletingRoom(false);
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminSaving(true);
    setAdminMsg(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newAdminUsername.trim().toLowerCase(),
          displayName: newAdminName.trim(),
          password: newAdminPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAdminMsg({ type: "err", text: data.error || "Gagal membuat akun admin." });
      } else {
        setAdminMsg({ type: "ok", text: `Akun admin "${data.user.username}" berhasil dibuat.` });
        setNewAdminUsername("");
        setNewAdminName("");
        setNewAdminPassword("");
        await loadAdminUsers();
      }
    } catch {
      setAdminMsg({ type: "err", text: "Koneksi terputus." });
    } finally {
      setAdminSaving(false);
    }
  };

  const handleDeleteAdmin = async (targetUsername: string) => {
    if (!window.confirm(`Hapus akun admin "${targetUsername}"?`)) return;
    setAdminMsg(null);
    try {
      const res = await fetch(`/api/admin/users?username=${encodeURIComponent(targetUsername)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setAdminMsg({ type: "err", text: data.error || "Gagal menghapus akun." });
      } else {
        setAdminMsg({ type: "ok", text: `Akun admin "${targetUsername}" telah dihapus.` });
        await loadAdminUsers();
      }
    } catch {
      setAdminMsg({ type: "err", text: "Koneksi terputus." });
    }
  };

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
          <div className="flex items-center gap-3">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-white/5 hover:bg-white/10 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Portal Admin</span>
            </Link>
            <BrandMark organization="BPS QUIZ" subtitle="Quiz Command Center" />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setShowAdminPanel((v) => !v);
                setAdminMsg(null);
                if (!showAdminPanel) loadAdminUsers();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold border transition cursor-pointer ${
                showAdminPanel
                  ? "border-[#D4AF37] bg-[#D4AF37]/15 text-[#F3DC94]"
                  : "border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#D4AF37]"
              }`}
            >
              <UserPlus className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Kelola Admin ({adminUsers.length || 1})</span>
            </button>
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

        {/* Admin Account Management Panel */}
        {showAdminPanel && (
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
            <LuxCard variant="gold" corners className="p-6 sm:p-7 space-y-6">
              <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <span className="text-[10.5px] uppercase tracking-[0.24em] text-[#D4AF37] font-semibold">
                    Admin Access Control
                  </span>
                  <h2 className="font-display text-xl font-bold mt-0.5">Manajemen Akun Admin</h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    Tambahkan akun panitia / host lain agar dapat login ke Portal Admin dengan kredensial masing-masing.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdminPanel(false)}
                  className="p-2 rounded-md border border-[var(--border-subtle)] hover:border-[#D4AF37] transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {adminMsg && (
                <div
                  className={`px-4 py-2.5 rounded-md text-xs border ${
                    adminMsg.type === "ok"
                      ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-300"
                      : "bg-rose-500/10 border-rose-500/35 text-rose-300"
                  }`}
                >
                  {adminMsg.text}
                </div>
              )}

              <div className="grid lg:grid-cols-12 gap-6">
                {/* Create New Admin Form */}
                <form onSubmit={handleCreateAdmin} className="lg:col-span-5 space-y-3.5">
                  <div className="text-xs font-semibold uppercase tracking-[0.18em] text-[#F3DC94]">
                    Buat Akun Admin Baru
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                      Username (huruf kecil / angka) *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={32}
                      value={newAdminUsername}
                      onChange={(e) => setNewAdminUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ""))}
                      placeholder="contoh: panitia_hr"
                      className="w-full lux-input px-3.5 py-2.5 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">Nama Tampilan *</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      value={newAdminName}
                      onChange={(e) => setNewAdminName(e.target.value)}
                      placeholder="Contoh: Panitia HRD"
                      className="w-full lux-input px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                      Password (minimal 8 karakter) *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full lux-input px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <LuxButton
                    type="submit"
                    disabled={adminSaving}
                    className="w-full py-2.5 text-xs uppercase tracking-[0.14em]"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{adminSaving ? "Menyimpan..." : "Tambah Akun Admin"}</span>
                  </LuxButton>
                </form>

                {/* Admin Users List */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-secondary)]">
                    Daftar Akun Admin Terdaftar ({adminUsers.length})
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {adminUsers.map((u) => {
                      const isSuper = u.role === "SUPER_ADMIN";
                      const isSelf = u.username.toLowerCase() === username.toLowerCase();
                      return (
                        <div
                          key={u.username}
                          className="flex items-center justify-between gap-3 px-4 py-3 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num font-bold text-white">{u.username}</span>
                              <span
                                className={`px-2 py-0.5 rounded-sm text-[10px] font-semibold uppercase ${
                                  isSuper
                                    ? "bg-[#D4AF37]/20 text-[#F3DC94] border border-[#D4AF37]/35"
                                    : "bg-sky-500/15 text-sky-300 border border-sky-500/30"
                                }`}
                              >
                                {isSuper ? "Super Admin" : "Admin"}
                              </span>
                              {isSelf && (
                                <span className="text-[10px] text-emerald-400 font-semibold">(Anda)</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                              {u.displayName} {!isSuper && `• Dibuat oleh ${u.createdBy}`}
                            </div>
                          </div>

                          {!isSuper && !isSelf && (
                            <button
                              type="button"
                              onClick={() => handleDeleteAdmin(u.username)}
                              title="Hapus akun admin"
                              className="p-2 rounded-sm text-rose-400 hover:bg-rose-500/15 transition cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </LuxCard>
          </motion.div>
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
              {activeRooms.map((room, idx) => (
                <LuxCard key={room.pin} variant="gold" className="p-5 flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num">
                        <span className="px-2 py-0.5 rounded-sm bg-[#D4AF37]/15 text-[#F3DC94] font-bold">
                          PIN {room.pin}
                        </span>
                        <span className="px-2 py-0.5 rounded-sm border border-[#D4AF37]/30 text-[#F3DC94]">
                          {room.accessCode}
                        </span>
                        <span className="text-[var(--text-secondary)]">{room.phase}</span>
                        {idx === 0 && activeRooms.length > 1 && (
                          <span className="px-1.5 py-0.5 rounded-sm bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold">
                            Terbaru
                          </span>
                        )}
                      </div>
                      <h3 className="font-display font-bold text-base mt-2">{room.title}</h3>
                      {room.createdAt > 0 && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] mt-1">
                          <Clock className="w-3 h-3 text-[#D4AF37]" />
                          <span>
                            Dibuka:{" "}
                            {new Date(room.createdAt).toLocaleString("id-ID", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      )}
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
                    <Link href={`/studio?editPin=${room.pin}`}>
                      <LuxButton variant="outline" className="py-2 px-3 text-xs">
                        <Edit3 className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>Edit</span>
                      </LuxButton>
                    </Link>
                    <Link href={`/stage/${room.pin}?k=${encodeURIComponent(room.accessGrantKey)}`} target="_blank">
                      <LuxButton variant="outline" className="py-2 px-3 text-xs">
                        <Monitor className="w-3.5 h-3.5" />
                        <span>Stage</span>
                      </LuxButton>
                    </Link>
                    <button
                      type="button"
                      title="Hapus ruangan"
                      onClick={() => setConfirmDeleteRoom(room)}
                      className="p-2 rounded-lg border border-rose-500/35 text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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
            <div className="flex items-center gap-3">
              {hiddenPresetIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestorePresets}
                  className="text-xs text-[#F3DC94] hover:underline cursor-pointer"
                >
                  Pulihkan Template ({hiddenPresetIds.length})
                </button>
              )}
              <span className="text-xs text-[var(--text-secondary)] font-mono-num">
                {visiblePresets.length} Templates
              </span>
            </div>
          </div>

          {visiblePresets.length === 0 ? (
            <LuxCard className="p-8 text-center space-y-2">
              <p className="text-sm text-[var(--text-secondary)]">
                Semua template preset telah dihapus. Gunakan <strong>Quiz Studio</strong> untuk membuat kuis custom.
              </p>
            </LuxCard>
          ) : (
            <div className="grid md:grid-cols-3 gap-5">
              {visiblePresets.map((preset, idx) => (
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
                      <button
                        type="button"
                        title="Hapus template"
                        onClick={() => handleDeletePreset(preset.id, preset.pkg.title)}
                        className="p-2.5 rounded-md border border-rose-500/35 text-rose-400 hover:bg-rose-500/15 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </LuxCard>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* CONFIRMATION POPUP: DELETE ACTIVE ROOM */}
      <AnimatePresence>
        {confirmDeleteRoom && (
          <motion.div
            key="delete-room-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 14 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0 }}
              className="w-full max-w-md"
            >
              <LuxCard className="p-6 space-y-5 border border-rose-500/40">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5 text-rose-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-display text-lg font-bold text-white">
                      Hapus Ruangan Kuis?
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                      Ruangan <strong className="text-white">{confirmDeleteRoom.title}</strong>{" "}
                      (<span className="text-[#F3DC94] font-semibold">PIN {confirmDeleteRoom.pin}</span> •{" "}
                      <span className="text-[#F3DC94]">{confirmDeleteRoom.accessCode}</span>) beserta{" "}
                      <strong className="text-white">{confirmDeleteRoom.playerCount} peserta</strong> dan
                      seluruh skor di dalamnya akan dihapus permanen.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <LuxButton
                    type="button"
                    variant="outline"
                    disabled={deletingRoom}
                    onClick={() => setConfirmDeleteRoom(null)}
                    className="w-full py-2.5 text-xs uppercase tracking-wider"
                  >
                    Batal
                  </LuxButton>
                  <LuxButton
                    type="button"
                    variant="danger"
                    disabled={deletingRoom}
                    onClick={handleConfirmDeleteRoom}
                    className="w-full py-2.5 text-xs uppercase tracking-wider"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deletingRoom ? "Menghapus..." : "Ya, Hapus"}</span>
                  </LuxButton>
                </div>
              </LuxCard>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
