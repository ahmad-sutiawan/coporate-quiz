"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import confetti from "canvas-confetti";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Gift,
  History,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxButton, LuxCard } from "@/components/LuxPrimitives";
import { SpinningWheelCanvas, SpinningWheelHandle } from "@/components/SpinningWheelCanvas";
import { soundEngine } from "@/lib/sound";
import {
  LUX_WHEEL_COLORS,
  WheelPersistedState,
  WheelPrize,
  WheelSegment,
  WheelWinnerLog,
  buildWinnerHistoryText,
  computeWheelSegments,
  createDefaultPrizes,
  createInitialWheelState,
  exportWheelHistoryToCsv,
  exportWheelHistoryToXlsx,
  formatWinnerTimestamp,
  getEligiblePrizes,
  loadWheelState,
  saveWheelState,
} from "@/lib/wheel";

type SidebarTab = "prizes" | "settings" | "history";

export default function SpinningWheelPage() {
  const wheelRef = useRef<SpinningWheelHandle | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<WheelPersistedState>(() => createInitialWheelState());

  // Presentation & Fullscreen UI
  const [presentationMode, setPresentationMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeTab, setActiveTab] = useState<SidebarTab>("prizes");

  // Spin & Winner Modal state
  const [isSpinning, setIsSpinning] = useState(false);
  const [pendingWinner, setPendingWinner] = useState<WheelSegment | null>(null);
  const [winnerNote, setWinnerNote] = useState("");
  const [copiedHistory, setCopiedHistory] = useState(false);

  // Add / Edit Prize form state
  const [newName, setNewName] = useState("");
  const [newStock, setNewStock] = useState(1);
  const [newWeight, setNewWeight] = useState(1);
  const [newColor, setNewColor] = useState(LUX_WHEEL_COLORS[0]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    stock: number;
    weight: number;
    color: string;
  } | null>(null);

  // Hydrate from localStorage on mount
  useEffect(() => {
    const loaded = loadWheelState();
    setState(loaded);
    setHydrated(true);
  }, []);

  // Persist every change to localStorage after hydration
  useEffect(() => {
    if (!hydrated) return;
    saveWheelState(state);
  }, [state, hydrated]);

  // Listen to browser fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const eligiblePrizes = useMemo(
    () => getEligiblePrizes(state.prizes, state.settings.autoDisableWhenEmpty),
    [state.prizes, state.settings.autoDisableWhenEmpty]
  );

  const segments = useMemo(
    () => computeWheelSegments(eligiblePrizes, state.settings.probabilityMode),
    [eligiblePrizes, state.settings.probabilityMode]
  );

  const totalRemainingStock = useMemo(
    () => state.prizes.reduce((acc, p) => acc + (p.enabled ? Math.max(0, p.stock) : 0), 0),
    [state.prizes]
  );

  const probabilityById = useMemo(() => {
    const map = new Map<string, number>();
    segments.forEach((s) => map.set(s.prize.id, s.probability));
    return map;
  }, [segments]);

  const fireCelebrationConfetti = useCallback(() => {
    const colors = ["#D4AF37", "#F3DC94", "#FFFFFF", "#10B981", "#38BDF8"];
    confetti({
      particleCount: 95,
      spread: 85,
      startVelocity: 45,
      origin: { y: 0.55 },
      colors,
    });
    setTimeout(() => {
      confetti({
        particleCount: 55,
        angle: 60,
        spread: 60,
        origin: { x: 0.08, y: 0.65 },
        colors,
      });
      confetti({
        particleCount: 55,
        angle: 120,
        spread: 60,
        origin: { x: 0.92, y: 0.65 },
        colors,
      });
    }, 240);
  }, []);

  const handleSpinStart = useCallback(() => {
    setIsSpinning(true);
    setPendingWinner(null);
  }, []);

  const handleSpinComplete = useCallback(
    (winnerSegment: WheelSegment) => {
      setIsSpinning(false);
      setWinnerNote("");
      setPendingWinner(winnerSegment);
      if (state.settings.soundEnabled) {
        soundEngine.wheelWin();
      }
      fireCelebrationConfetti();
    },
    [state.settings.soundEnabled, fireCelebrationConfetti]
  );

  // Keyboard shortcut: Space to spin (when idle and not typing)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (pendingWinner || isSpinning || segments.length === 0) return;
      e.preventDefault();
      wheelRef.current?.spin();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingWinner, isSpinning, segments.length]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setPresentationMode(true);
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback: at least toggle presentation mode
      setPresentationMode((v) => !v);
    }
  };

  /**
   * Commit winner result:
   * - "continue": decrement stock by 1 (and auto-disable if stock hits 0 and autoDisableWhenEmpty is on)
   * - "remove": immediately disable/remove prize from the wheel so it can never be drawn again
   */
  const commitWinnerDecision = (mode: "continue" | "remove") => {
    if (!pendingWinner) return;
    const prize = pendingWinner.prize;
    const logEntry: WheelWinnerLog = {
      id: `win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber: state.history.length + 1,
      prizeId: prize.id,
      prizeName: prize.name,
      prizeColor: prize.color,
      winnerNote: winnerNote.trim(),
      drawnAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      history: [logEntry, ...prev.history],
      prizes: prev.prizes.map((p) => {
        if (p.id !== prize.id) return p;
        if (mode === "remove") {
          return { ...p, stock: 0, enabled: false };
        }
        const nextStock = Math.max(0, p.stock - 1);
        const shouldDisable = prev.settings.autoDisableWhenEmpty && nextStock <= 0;
        return {
          ...p,
          stock: nextStock,
          enabled: shouldDisable ? false : p.enabled,
        };
      }),
    }));

    setPendingWinner(null);
    setWinnerNote("");
  };

  // CRUD Handlers
  const handleAddPrize = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const safeStock = Math.max(1, Number(newStock) || 1);
    const safeWeight = Math.max(0.1, Number(newWeight) || 1);
    const created: WheelPrize = {
      id: `prize-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      color: newColor,
      stock: safeStock,
      initialStock: safeStock,
      weight: safeWeight,
      enabled: true,
    };
    setState((prev) => ({ ...prev, prizes: [...prev.prizes, created] }));
    setNewName("");
    setNewStock(1);
    setNewWeight(1);
    setNewColor(LUX_WHEEL_COLORS[(state.prizes.length + 1) % LUX_WHEEL_COLORS.length]);
  };

  const startEditPrize = (p: WheelPrize) => {
    setEditingId(p.id);
    setEditDraft({ name: p.name, stock: p.stock, weight: p.weight, color: p.color });
  };

  const saveEditPrize = (id: string) => {
    if (!editDraft || !editDraft.name.trim()) return;
    const safeStock = Math.max(0, Number(editDraft.stock) || 0);
    const safeWeight = Math.max(0.1, Number(editDraft.weight) || 1);
    setState((prev) => ({
      ...prev,
      prizes: prev.prizes.map((p) =>
        p.id === id
          ? {
              ...p,
              name: editDraft.name.trim(),
              stock: safeStock,
              initialStock: Math.max(p.initialStock, safeStock),
              weight: safeWeight,
              color: editDraft.color,
              enabled: safeStock > 0 ? p.enabled : prev.settings.autoDisableWhenEmpty ? false : p.enabled,
            }
          : p
      ),
    }));
    setEditingId(null);
    setEditDraft(null);
  };

  const handleDeletePrize = (id: string, name: string) => {
    if (!window.confirm(`Hapus hadiah "${name}" dari daftar?`)) return;
    setState((prev) => ({
      ...prev,
      prizes: prev.prizes.filter((p) => p.id !== id),
    }));
  };

  const handleTogglePrize = (id: string) => {
    setState((prev) => ({
      ...prev,
      prizes: prev.prizes.map((p) => {
        if (p.id !== id) return p;
        const nextEnabled = !p.enabled;
        // If re-enabling a prize with 0 stock, bump stock to 1 so it can participate
        const nextStock = nextEnabled && p.stock === 0 && prev.settings.autoDisableWhenEmpty ? 1 : p.stock;
        return { ...p, enabled: nextEnabled, stock: nextStock };
      }),
    }));
  };

  const handleRestoreStocks = () => {
    if (!window.confirm("Pulihkan semua stok hadiah ke jumlah awal dan aktifkan kembali?")) return;
    setState((prev) => ({
      ...prev,
      prizes: prev.prizes.map((p) => ({
        ...p,
        stock: Math.max(1, p.initialStock),
        enabled: true,
      })),
    }));
  };

  const handleResetDefaultPrizes = () => {
    if (!window.confirm("Reset daftar hadiah ke preset bawaan? Riwayat pemenang tidak ikut dihapus.")) return;
    setState((prev) => ({
      ...prev,
      prizes: createDefaultPrizes(),
    }));
  };

  const handleCopyHistory = async () => {
    if (state.history.length === 0) return;
    const text = buildWinnerHistoryText(state.history, state.eventTitle);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedHistory(true);
      setTimeout(() => setCopiedHistory(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleClearHistory = () => {
    if (!window.confirm("Hapus seluruh riwayat pemenang?")) return;
    setState((prev) => ({ ...prev, history: [] }));
  };

  return (
    <main className="relative min-h-screen flex flex-col">
      <DynamicLuxBackground />

      {/* Top Executive Bar */}
      <header className="relative z-20 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {!presentationMode && (
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-white/5 hover:bg-white/10 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-white transition-colors shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Portal Admin</span>
              </Link>
            )}
            <BrandMark size="sm" />
            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[10px] font-mono-num uppercase tracking-wider text-[#F3DC94]">
              <Gift className="w-3 h-3" />
              Lucky Wheel
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Sound Toggle */}
            <button
              type="button"
              onClick={() =>
                setState((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, soundEnabled: !prev.settings.soundEnabled },
                }))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border text-xs transition-colors ${
                state.settings.soundEnabled
                  ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-300"
                  : "bg-white/5 border-[var(--border-subtle)] text-[var(--text-secondary)]"
              }`}
              title="Aktifkan/Matikan Efek Suara"
            >
              {state.settings.soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {state.settings.soundEnabled ? "Audio ON" : "Mute"}
              </span>
            </button>

            {/* Hide/Show Config Panel (Presentation Mode) */}
            <button
              type="button"
              onClick={() => setPresentationMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border text-xs transition-colors ${
                presentationMode
                  ? "bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#F3DC94]"
                  : "bg-white/5 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white"
              }`}
              title="Sembunyikan panel pengaturan untuk tampilan proyektor/TV"
            >
              {presentationMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {presentationMode ? "Tampilkan Pengaturan" : "Mode Proyektor"}
              </span>
            </button>

            {/* Fullscreen API Button */}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-white/5 hover:bg-white/10 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-white transition-colors"
              title="Layar Penuh (Fullscreen)"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">{isFullscreen ? "Keluar Fullscreen" : "Fullscreen"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div
        className={`relative z-10 flex-1 w-full mx-auto px-4 sm:px-6 py-6 ${
          presentationMode ? "max-w-5xl flex flex-col items-center justify-center" : "max-w-7xl"
        }`}
      >
        <div
          className={`grid gap-8 items-start ${
            presentationMode ? "grid-cols-1 w-full" : "lg:grid-cols-12"
          }`}
        >
          {/* LEFT / CENTER: WHEEL STAGE */}
          <section
            className={`flex flex-col items-center justify-center ${
              presentationMode ? "w-full py-2" : "lg:col-span-7"
            }`}
          >
            {/* Event Title */}
            <div className="text-center mb-4">
              <div className="inline-flex items-center gap-2 text-[10.5px] uppercase tracking-[0.26em] text-[#D4AF37] font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Executive Prize Draw</span>
              </div>
              <h1
                className={`font-display font-extrabold tracking-tight mt-1 ${
                  presentationMode ? "text-3xl sm:text-5xl" : "text-2xl sm:text-3xl"
                }`}
              >
                {state.eventTitle}
              </h1>
            </div>

            {/* High-DPI Spinning Wheel Canvas */}
            <SpinningWheelCanvas
              ref={wheelRef}
              segments={segments}
              spinDurationSec={state.settings.spinDurationSec}
              soundEnabled={state.settings.soundEnabled}
              showStockOnWheel={state.settings.showStockOnWheel}
              isSpinning={isSpinning}
              onSpinStart={handleSpinStart}
              onSpinComplete={handleSpinComplete}
              size={presentationMode ? 580 : 490}
            />

            {/* Primary Spin CTA & Quick Stats */}
            <div className="mt-5 flex flex-col items-center gap-3 w-full max-w-md">
              <LuxButton
                variant="gold"
                disabled={isSpinning || segments.length === 0}
                onClick={() => wheelRef.current?.spin()}
                className="w-full py-4 text-sm sm:text-base font-extrabold uppercase tracking-[0.2em] shadow-[0_12px_38px_rgba(212,175,55,0.3)]"
              >
                {isSpinning
                  ? "MENGUNDI HADIAH..."
                  : segments.length === 0
                    ? "STOK HADIAH HABIS"
                    : "PUTAR UNDIAN SEKARANG"}
              </LuxButton>

              <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] font-mono-num text-[var(--text-secondary)]">
                <span>
                  Segmen Aktif: <strong className="text-[#F3DC94]">{segments.length}</strong>
                </span>
                <span>•</span>
                <span>
                  Total Sisa Stok: <strong className="text-emerald-400">{totalRemainingStock}</strong>
                </span>
                <span>•</span>
                <span>
                  Sudah Keluar: <strong className="text-sky-300">{state.history.length}</strong>
                </span>
                <span className="hidden sm:inline">•</span>
                <span className="hidden sm:inline text-[var(--text-muted)]">
                  Tekan <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white">Space</kbd> untuk putar
                </span>
              </div>
            </div>
          </section>

          {/* RIGHT: CONFIGURATION & WINNER HISTORY PANEL (Hidden in Presentation Mode) */}
          {!presentationMode && (
            <aside className="lg:col-span-5 space-y-4">
              <LuxCard variant="default" corners className="p-5">
                {/* Panel Tabs */}
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-subtle)] mb-5">
                  <button
                    type="button"
                    onClick={() => setActiveTab("prizes")}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-sm text-xs font-semibold transition-colors ${
                      activeTab === "prizes"
                        ? "bg-[#D4AF37]/20 text-[#F3DC94] border border-[#D4AF37]/40"
                        : "text-[var(--text-secondary)] hover:text-white"
                    }`}
                  >
                    <Gift className="w-3.5 h-3.5" />
                    <span>Hadiah ({state.prizes.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("settings")}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-sm text-xs font-semibold transition-colors ${
                      activeTab === "settings"
                        ? "bg-[#D4AF37]/20 text-[#F3DC94] border border-[#D4AF37]/40"
                        : "text-[var(--text-secondary)] hover:text-white"
                    }`}
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Aturan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-sm text-xs font-semibold transition-colors ${
                      activeTab === "history"
                        ? "bg-[#D4AF37]/20 text-[#F3DC94] border border-[#D4AF37]/40"
                        : "text-[var(--text-secondary)] hover:text-white"
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Riwayat ({state.history.length})</span>
                  </button>
                </div>

                {/* TAB 1: PRIZES CRUD */}
                {activeTab === "prizes" && (
                  <div className="space-y-4">
                    {/* Add New Prize Form */}
                    <form
                      onSubmit={handleAddPrize}
                      className="p-3.5 rounded-md bg-[var(--bg-canvas)]/75 border border-[var(--border-subtle)] space-y-3"
                    >
                      <div className="text-[10.5px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold">
                        Tambah Hadiah Baru
                      </div>
                      <input
                        type="text"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="Nama hadiah (misal: Emas 2 Gram)"
                        className="w-full px-3 py-2 rounded-sm bg-[#0B101D] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-sm"
                        required
                      />
                      <div className="grid grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[10px] uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                            Stok
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={newStock}
                            onChange={(e) => setNewStock(Math.max(1, Number(e.target.value) || 1))}
                            className="w-full px-2.5 py-1.5 rounded-sm bg-[#0B101D] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none font-mono-num text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                            Bobot
                          </label>
                          <input
                            type="number"
                            min={0.5}
                            max={100}
                            step={0.5}
                            value={newWeight}
                            onChange={(e) => setNewWeight(Math.max(0.5, Number(e.target.value) || 1))}
                            className="w-full px-2.5 py-1.5 rounded-sm bg-[#0B101D] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none font-mono-num text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                            Warna
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="color"
                              value={newColor}
                              onChange={(e) => setNewColor(e.target.value)}
                              className="w-9 h-8 rounded-sm bg-transparent border border-[var(--border-subtle)] cursor-pointer"
                            />
                            <button
                              type="submit"
                              className="flex-1 h-8 rounded-sm lux-gold-gradient text-[#06080D] font-bold text-xs inline-flex items-center justify-center gap-1 hover:brightness-110 transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Tambah
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Quick Luxury Color Swatches */}
                      <div className="flex items-center gap-1.5 pt-0.5 flex-wrap">
                        {LUX_WHEEL_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setNewColor(c)}
                            className={`w-5 h-5 rounded-full border transition-transform ${
                              newColor === c ? "scale-125 border-white" : "border-white/25 hover:scale-110"
                            }`}
                            style={{ backgroundColor: c }}
                            title={c}
                          />
                        ))}
                      </div>
                    </form>

                    {/* Prize List */}
                    <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                      {state.prizes.map((p) => {
                        const prob = probabilityById.get(p.id) ?? 0;
                        const isEditing = editingId === p.id && editDraft;

                        if (isEditing) {
                          return (
                            <div
                              key={p.id}
                              className="p-3 rounded-md bg-[#0E1526] border border-[#D4AF37]/50 space-y-2.5"
                            >
                              <input
                                type="text"
                                value={editDraft.name}
                                onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                                className="w-full px-2.5 py-1.5 rounded-sm bg-[#06080D] border border-[var(--border-subtle)] text-sm"
                              />
                              <div className="grid grid-cols-3 gap-2">
                                <div>
                                  <span className="text-[10px] text-[var(--text-secondary)]">Stok</span>
                                  <input
                                    type="number"
                                    min={0}
                                    value={editDraft.stock}
                                    onChange={(e) =>
                                      setEditDraft({ ...editDraft, stock: Math.max(0, Number(e.target.value) || 0) })
                                    }
                                    className="w-full px-2 py-1 rounded-sm bg-[#06080D] border border-[var(--border-subtle)] font-mono-num text-xs"
                                  />
                                </div>
                                <div>
                                  <span className="text-[10px] text-[var(--text-secondary)]">Bobot</span>
                                  <input
                                    type="number"
                                    min={0.5}
                                    step={0.5}
                                    value={editDraft.weight}
                                    onChange={(e) =>
                                      setEditDraft({
                                        ...editDraft,
                                        weight: Math.max(0.5, Number(e.target.value) || 1),
                                      })
                                    }
                                    className="w-full px-2 py-1 rounded-sm bg-[#06080D] border border-[var(--border-subtle)] font-mono-num text-xs"
                                  />
                                </div>
                                <div>
                                  <span className="text-[10px] text-[var(--text-secondary)]">Warna</span>
                                  <input
                                    type="color"
                                    value={editDraft.color}
                                    onChange={(e) => setEditDraft({ ...editDraft, color: e.target.value })}
                                    className="w-full h-7 rounded-sm bg-transparent border border-[var(--border-subtle)] cursor-pointer"
                                  />
                                </div>
                              </div>
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingId(null);
                                    setEditDraft(null);
                                  }}
                                  className="px-2.5 py-1 rounded-sm text-xs text-[var(--text-secondary)] hover:text-white"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => saveEditPrize(p.id)}
                                  className="px-3 py-1 rounded-sm bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold"
                                >
                                  Simpan
                                </button>
                              </div>
                            </div>
                          );
                        }

                        const depleted = p.stock <= 0;
                        return (
                          <div
                            key={p.id}
                            className={`flex items-center justify-between gap-2.5 p-3 rounded-md border transition-colors ${
                              p.enabled && (!state.settings.autoDisableWhenEmpty || !depleted)
                                ? "bg-[var(--bg-canvas)]/70 border-[var(--border-subtle)]"
                                : "bg-[var(--bg-canvas)]/30 border-[var(--border-subtle)]/50 opacity-55"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => handleTogglePrize(p.id)}
                                className="w-4 h-4 rounded-sm shrink-0 border border-white/30 flex items-center justify-center"
                                style={{ backgroundColor: p.enabled ? p.color : "transparent" }}
                                title={p.enabled ? "Nonaktifkan dari roda" : "Aktifkan di roda"}
                              >
                                {p.enabled && <Check className="w-2.5 h-2.5 text-white" />}
                              </button>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold truncate">{p.name}</div>
                                <div className="flex items-center gap-2 text-[10.5px] font-mono-num text-[var(--text-secondary)]">
                                  <span className={depleted ? "text-rose-400" : "text-emerald-400"}>
                                    Stok: {p.stock}
                                  </span>
                                  <span>•</span>
                                  <span>Bobot: {p.weight}</span>
                                  <span>•</span>
                                  <span className="text-[#F3DC94]">{(prob * 100).toFixed(1)}%</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditPrize(p)}
                                className="p-1.5 rounded-sm text-[var(--text-secondary)] hover:text-[#F3DC94] hover:bg-white/5"
                                title="Edit hadiah"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePrize(p.id, p.name)}
                                className="p-1.5 rounded-sm text-[var(--text-secondary)] hover:text-rose-400 hover:bg-rose-500/10"
                                title="Hapus hadiah"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Quick Maintenance Actions */}
                    <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleRestoreStocks}
                        className="inline-flex items-center gap-1.5 text-[11px] text-[#F3DC94] hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Pulihkan Semua Stok
                      </button>
                      <button
                        type="button"
                        onClick={handleResetDefaultPrizes}
                        className="text-[11px] text-[var(--text-secondary)] hover:text-white"
                      >
                        Reset Preset Default
                      </button>
                    </div>
                  </div>
                )}

                {/* TAB 2: SETTINGS */}
                {activeTab === "settings" && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[10.5px] uppercase tracking-[0.2em] text-[var(--text-secondary)] mb-1.5">
                        Judul Acara di Layar Undian
                      </label>
                      <input
                        type="text"
                        value={state.eventTitle}
                        onChange={(e) => setState((prev) => ({ ...prev, eventTitle: e.target.value }))}
                        className="w-full px-3 py-2 rounded-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-sm"
                      />
                    </div>

                    <div className="p-3.5 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] space-y-3">
                      <label className="flex items-start justify-between gap-3 cursor-pointer">
                        <div>
                          <div className="text-xs font-semibold">Otomatis Nonaktifkan Saat Stok Habis</div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            Hadiah dengan stok 0 otomatis hilang dari roda agar tidak terpilih dua kali.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={state.settings.autoDisableWhenEmpty}
                          onChange={(e) =>
                            setState((prev) => ({
                              ...prev,
                              settings: { ...prev.settings, autoDisableWhenEmpty: e.target.checked },
                            }))
                          }
                          className="mt-1 accent-[#D4AF37] w-4 h-4"
                        />
                      </label>

                      <label className="flex items-start justify-between gap-3 cursor-pointer pt-2.5 border-t border-[var(--border-subtle)]">
                        <div>
                          <div className="text-xs font-semibold">Tampilkan Sisa Stok di Roda</div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            Menampilkan label kecil jumlah stok pada tiap segmen hadiah.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={state.settings.showStockOnWheel}
                          onChange={(e) =>
                            setState((prev) => ({
                              ...prev,
                              settings: { ...prev.settings, showStockOnWheel: e.target.checked },
                            }))
                          }
                          className="mt-1 accent-[#D4AF37] w-4 h-4"
                        />
                      </label>
                    </div>

                    <div>
                      <label className="block text-[10.5px] uppercase tracking-[0.2em] text-[var(--text-secondary)] mb-1.5">
                        Mode Pembagian Probabilitas & Segmen
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setState((prev) => ({
                              ...prev,
                              settings: { ...prev.settings, probabilityMode: "weight" },
                            }))
                          }
                          className={`p-3 rounded-md border text-left transition-colors ${
                            state.settings.probabilityMode === "weight"
                              ? "bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#F3DC94]"
                              : "bg-[var(--bg-canvas)]/60 border-[var(--border-subtle)] text-[var(--text-secondary)]"
                          }`}
                        >
                          <div className="text-xs font-bold">Berdasarkan Bobot</div>
                          <div className="text-[10.5px] opacity-80 mt-0.5">
                            Peluang mengikuti angka bobot tiap hadiah
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setState((prev) => ({
                              ...prev,
                              settings: { ...prev.settings, probabilityMode: "stock" },
                            }))
                          }
                          className={`p-3 rounded-md border text-left transition-colors ${
                            state.settings.probabilityMode === "stock"
                              ? "bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#F3DC94]"
                              : "bg-[var(--bg-canvas)]/60 border-[var(--border-subtle)] text-[var(--text-secondary)]"
                          }`}
                        >
                          <div className="text-xs font-bold">Berdasarkan Sisa Stok</div>
                          <div className="text-[10.5px] opacity-80 mt-0.5">
                            Semakin banyak stok, semakin besar segmennya
                          </div>
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-[var(--text-secondary)] uppercase tracking-wider text-[10.5px]">
                          Durasi Putaran Roda
                        </span>
                        <span className="font-mono-num font-bold text-[#F3DC94]">
                          {state.settings.spinDurationSec.toFixed(1)} detik
                        </span>
                      </div>
                      <input
                        type="range"
                        min={4}
                        max={10}
                        step={0.5}
                        value={state.settings.spinDurationSec}
                        onChange={(e) =>
                          setState((prev) => ({
                            ...prev,
                            settings: { ...prev.settings, spinDurationSec: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[#D4AF37]"
                      />
                    </div>

                    <div className="p-3 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[11px] text-emerald-300">
                      Seluruh daftar hadiah, sisa stok, pengaturan, dan riwayat pemenang tersimpan otomatis di{" "}
                      <strong>localStorage</strong> browser ini (aman jika ter-refresh).
                    </div>
                  </div>
                )}

                {/* TAB 3: WINNER HISTORY & EXPORT */}
                {activeTab === "history" && (
                  <div className="space-y-4">
                    {/* Export Toolbar */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={state.history.length === 0}
                        onClick={handleCopyHistory}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sm bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-[var(--border-subtle)] text-xs font-semibold transition-colors"
                      >
                        {copiedHistory ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#F3DC94]" />
                        )}
                        <span>{copiedHistory ? "Tersalin" : "Salin"}</span>
                      </button>
                      <button
                        type="button"
                        disabled={state.history.length === 0}
                        onClick={() => exportWheelHistoryToCsv(state.history, state.eventTitle)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sm bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-[var(--border-subtle)] text-xs font-semibold transition-colors"
                      >
                        <Download className="w-3.5 h-3.5 text-sky-300" />
                        <span>CSV</span>
                      </button>
                      <button
                        type="button"
                        disabled={state.history.length === 0}
                        onClick={() => exportWheelHistoryToXlsx(state.history, state.eventTitle)}
                        className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sm bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 disabled:opacity-40 border border-[#D4AF37]/40 text-[#F3DC94] text-xs font-semibold transition-colors"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Excel</span>
                      </button>
                    </div>

                    {/* History List */}
                    {state.history.length === 0 ? (
                      <div className="py-12 text-center text-xs text-[var(--text-secondary)] border border-dashed border-[var(--border-subtle)] rounded-md">
                        Belum ada undian yang dilakukan. Putar roda untuk mencatat riwayat pemenang.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                        {state.history.map((log) => (
                          <div
                            key={log.id}
                            className="p-3 rounded-md bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] flex items-start justify-between gap-3"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
                                style={{ backgroundColor: log.prizeColor }}
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-bold truncate">{log.prizeName}</div>
                                {log.winnerNote && (
                                  <div className="text-xs text-[#F3DC94] mt-0.5 truncate">
                                    Pemenang: {log.winnerNote}
                                  </div>
                                )}
                                <div className="text-[10.5px] font-mono-num text-[var(--text-secondary)] mt-0.5">
                                  Putaran #{log.roundNumber} • {formatWinnerTimestamp(log.drawnAt)}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {state.history.length > 0 && (
                      <div className="pt-2 border-t border-[var(--border-subtle)] flex justify-end">
                        <button
                          type="button"
                          onClick={handleClearHistory}
                          className="text-[11px] text-rose-400 hover:underline inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          Bersihkan Riwayat
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </LuxCard>
            </aside>
          )}
        </div>
      </div>

      {/* DRAMATIC WINNER ANNOUNCEMENT MODAL */}
      <AnimatePresence>
        {pendingWinner && (
          <motion.div
            key="winner-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.82, opacity: 0, y: 24 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              className="w-full max-w-lg"
            >
              <LuxCard variant="gold" corners className="p-8 text-center relative overflow-hidden">
                <button
                  type="button"
                  onClick={() => commitWinnerDecision("continue")}
                  className="absolute top-4 right-4 p-1.5 rounded-sm text-[var(--text-secondary)] hover:text-white hover:bg-white/10"
                  title="Tutup & Lanjut"
                >
                  <X className="w-4 h-4" />
                </button>

                <div
                  className="w-20 h-20 rounded-xl mx-auto flex items-center justify-center shadow-[0_0_50px_rgba(212,175,55,0.45)] border-2 border-[#F3DC94]"
                  style={{ backgroundColor: pendingWinner.prize.color }}
                >
                  <Trophy className="w-10 h-10 text-white drop-shadow" />
                </div>

                <div className="mt-5 text-[11px] uppercase tracking-[0.28em] text-[#D4AF37] font-bold">
                  Selamat • Hadiah Terpilih
                </div>

                <h2 className="font-display text-3xl sm:text-4xl font-extrabold lux-gold-text mt-2 leading-tight">
                  {pendingWinner.prize.name}
                </h2>

                <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-1 rounded-sm bg-white/5 border border-[var(--border-subtle)] text-xs font-mono-num text-[var(--text-secondary)]">
                  <span>Putaran #{state.history.length + 1}</span>
                  <span>•</span>
                  <span>
                    Sisa Stok Setelah Ini:{" "}
                    <strong className="text-emerald-400">
                      {Math.max(0, pendingWinner.prize.stock - 1)}
                    </strong>
                  </span>
                </div>

                {/* Optional Winner Name Input for Committee Log */}
                <div className="mt-6 text-left">
                  <label className="block text-[10.5px] uppercase tracking-[0.2em] text-[var(--text-secondary)] mb-1.5">
                    Catatan / Nama Pemenang (Opsional)
                  </label>
                  <input
                    type="text"
                    value={winnerNote}
                    onChange={(e) => setWinnerNote(e.target.value)}
                    placeholder="Contoh: Budi Santoso — Dept. Operasional"
                    className="w-full px-3.5 py-2.5 rounded-sm bg-[#06080D]/90 border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-sm"
                  />
                </div>

                {/* Action Buttons */}
                <div className="mt-6 grid sm:grid-cols-2 gap-3">
                  <LuxButton
                    variant="gold"
                    onClick={() => commitWinnerDecision("continue")}
                    className="w-full py-3.5 text-xs font-extrabold uppercase tracking-[0.14em]"
                  >
                    Tutup &amp; Lanjut
                  </LuxButton>
                  <LuxButton
                    variant="outline"
                    onClick={() => commitWinnerDecision("remove")}
                    className="w-full py-3.5 text-xs font-bold uppercase tracking-[0.14em] border-rose-500/45 text-rose-300 hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Hadiah Ini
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
