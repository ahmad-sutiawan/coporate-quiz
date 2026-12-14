"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import confetti from "canvas-confetti";
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowLeft,
  ArrowUpZA,
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  History,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Shuffle,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  UserPlus,
  Users,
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
  WheelParticipant,
  WheelPersistedState,
  WheelSegment,
  WheelWinnerLog,
  buildWinnerHistoryText,
  computeWheelSegments,
  createDefaultParticipants,
  createInitialWheelState,
  downloadParticipantTemplateXlsx,
  downloadWinnerProofPng,
  exportWheelHistoryToCsv,
  exportWheelHistoryToXlsx,
  formatWinnerTimestamp,
  getEligibleParticipants,
  loadWheelState,
  parseBulkParticipants,
  parseParticipantsFromExcelBuffer,
  saveWheelState,
} from "@/lib/wheel";

type SidebarTab = "participants" | "settings" | "history";
type AddMode = "paste" | "excel" | "single";
type StatusFilter = "all" | "active" | "inactive";
type SortOrder = "default" | "az" | "za";

export default function SpinningWheelPage() {
  const wheelRef = useRef<SpinningWheelHandle | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<WheelPersistedState>(() => createInitialWheelState());

  // Presentation & Fullscreen UI
  const [presentationMode, setPresentationMode] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeTab, setActiveTab] = useState<SidebarTab>("participants");
  const [addMode, setAddMode] = useState<AddMode>("paste");

  // Search, Filter & Sort state
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("default");

  // Bulk Paste & Excel Import state
  const [bulkText, setBulkText] = useState("");
  const [importFeedback, setImportFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [excelReplaceMode, setExcelReplaceMode] = useState(false);

  // Spin & Winner Modal state
  const [isSpinning, setIsSpinning] = useState(false);
  const [pendingWinner, setPendingWinner] = useState<WheelSegment | null>(null);
  const [confirmRemoveModal, setConfirmRemoveModal] = useState(false);
  const [autoCaptureProof, setAutoCaptureProof] = useState(true);
  const [capturingProof, setCapturingProof] = useState(false);
  const [copiedHistory, setCopiedHistory] = useState(false);

  // Single Add / Inline Edit Participant state (4 variables: Nama, ID, Bagian, PT)
  const [newName, setNewName] = useState("");
  const [newEmpId, setNewEmpId] = useState("");
  const [newDept, setNewDept] = useState("");
  const [newCompany, setNewCompany] = useState("");
  const [newColor, setNewColor] = useState(LUX_WHEEL_COLORS[0]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    name: string;
    employeeId: string;
    department: string;
    company: string;
    tickets: number;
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

  const eligibleParticipants = useMemo(
    () => getEligibleParticipants(state.participants, state.settings.autoRemoveWinner),
    [state.participants, state.settings.autoRemoveWinner]
  );

  const segments = useMemo(
    () => computeWheelSegments(eligibleParticipants, state.settings.probabilityMode),
    [eligibleParticipants, state.settings.probabilityMode]
  );

  const probabilityById = useMemo(() => {
    const map = new Map<string, number>();
    segments.forEach((s) => map.set(s.participant.id, s.probability));
    return map;
  }, [segments]);

  const inactiveCount = state.participants.length - eligibleParticipants.length;

  // Filtered & Sorted participant list for management UI
  const filteredParticipants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = state.participants.filter((p) => {
      const isActive = p.enabled && (!state.settings.autoRemoveWinner || p.tickets > 0);
      if (statusFilter === "active" && !isActive) return false;
      if (statusFilter === "inactive" && isActive) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.employeeId && p.employeeId.toLowerCase().includes(q)) ||
        (p.department && p.department.toLowerCase().includes(q)) ||
        (p.company && p.company.toLowerCase().includes(q))
      );
    });

    if (sortOrder === "az") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }));
    }
    if (sortOrder === "za") {
      return [...list].sort((a, b) => b.name.localeCompare(a.name, "id", { sensitivity: "base" }));
    }
    return list;
  }, [state.participants, state.settings.autoRemoveWinner, searchQuery, statusFilter, sortOrder]);

  const bulkPreviewCount = useMemo(() => {
    if (!bulkText.trim()) return 0;
    return parseBulkParticipants(bulkText, 0).length;
  }, [bulkText]);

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
      setPresentationMode((v) => !v);
    }
  };

  /**
   * Commit winner result:
   * - "continue": record winner, decrement tickets by 1 (and auto-disable if tickets === 0 when autoRemoveWinner is on)
   * - "remove": optionally download PNG proof capture, record winner in history, and permanently remove participant from list
   */
  const commitWinnerDecision = async (mode: "continue" | "remove", downloadProof = false) => {
    if (!pendingWinner) return;
    const part = pendingWinner.participant;
    const drawnAtIso = new Date().toISOString();
    const roundNumber = state.history.length + 1;

    if (downloadProof) {
      setCapturingProof(true);
      try {
        await downloadWinnerProofPng({
          participant: part,
          eventTitle: state.eventTitle,
          roundNumber,
          drawnAtIso,
        });
      } finally {
        setCapturingProof(false);
      }
    }

    const logEntry: WheelWinnerLog = {
      id: `win-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      roundNumber,
      participantId: part.id,
      participantName: part.name,
      employeeId: part.employeeId,
      department: part.department,
      company: part.company,
      color: part.color,
      drawnAt: drawnAtIso,
    };

    setState((prev) => ({
      ...prev,
      history: [logEntry, ...prev.history],
      participants:
        mode === "remove"
          ? prev.participants.filter((p) => p.id !== part.id)
          : prev.participants.map((p) => {
              if (p.id !== part.id) return p;
              const nextTickets = Math.max(0, p.tickets - 1);
              const shouldDisable = prev.settings.autoRemoveWinner && nextTickets <= 0;
              return {
                ...p,
                tickets: nextTickets,
                enabled: shouldDisable ? false : p.enabled,
              };
            }),
    }));

    setConfirmRemoveModal(false);
    setPendingWinner(null);
  };

  // Bulk Copy-Paste Handler
  const handleApplyBulkPaste = (replaceAll: boolean) => {
    setImportFeedback(null);
    const parsed = parseBulkParticipants(bulkText, replaceAll ? 0 : state.participants.length);
    if (parsed.length === 0) {
      setImportFeedback({ type: "err", text: "Tidak ada nama peserta valid yang terdeteksi." });
      return;
    }
    setState((prev) => ({
      ...prev,
      participants: replaceAll ? parsed : [...prev.participants, ...parsed],
    }));
    setBulkText("");
    setImportFeedback({
      type: "ok",
      text: replaceAll
        ? `Berhasil mengganti daftar dengan ${parsed.length} peserta.`
        : `Berhasil menambahkan ${parsed.length} peserta baru.`,
    });
  };

  // Excel (.xlsx / .xls / .csv) Import Handler
  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportFeedback(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseParticipantsFromExcelBuffer(
        buf,
        excelReplaceMode ? 0 : state.participants.length
      );
      if (parsed.length === 0) {
        setImportFeedback({
          type: "err",
          text: "File Excel kosong atau tidak ditemukan kolom Nama Peserta.",
        });
      } else {
        setState((prev) => ({
          ...prev,
          participants: excelReplaceMode ? parsed : [...prev.participants, ...parsed],
        }));
        setImportFeedback({
          type: "ok",
          text: excelReplaceMode
            ? `Berhasil memuat ${parsed.length} peserta dari "${file.name}" (mengganti daftar lama).`
            : `Berhasil menambahkan ${parsed.length} peserta dari "${file.name}".`,
        });
      }
    } catch {
      setImportFeedback({
        type: "err",
        text: "Gagal membaca file Excel/CSV. Pastikan format file valid.",
      });
    } finally {
      if (excelInputRef.current) excelInputRef.current.value = "";
    }
  };

  // Single Add Handler (4 variables: Nama, ID, Bagian, PT)
  const handleAddSingle = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const created: WheelParticipant = {
      id: `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      employeeId: newEmpId.trim(),
      department: newDept.trim(),
      company: newCompany.trim(),
      color: newColor,
      tickets: 1,
      initialTickets: 1,
      weight: 1,
      enabled: true,
    };
    setState((prev) => ({ ...prev, participants: [...prev.participants, created] }));
    setNewName("");
    setNewEmpId("");
    setNewDept("");
    setNewCompany("");
    setNewColor(LUX_WHEEL_COLORS[(state.participants.length + 1) % LUX_WHEEL_COLORS.length]);
  };

  // Sort / Shuffle actual wheel order
  const handleSortWheelOrder = (order: "az" | "za" | "shuffle") => {
    if (order === "az" || order === "za") {
      setSortOrder(order);
      setState((prev) => ({
        ...prev,
        participants: [...prev.participants].sort((a, b) =>
          order === "az"
            ? a.name.localeCompare(b.name, "id", { sensitivity: "base" })
            : b.name.localeCompare(a.name, "id", { sensitivity: "base" })
        ),
      }));
    } else {
      setSortOrder("default");
      setState((prev) => {
        const arr = [...prev.participants];
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return { ...prev, participants: arr };
      });
    }
  };

  const startEditParticipant = (p: WheelParticipant) => {
    setEditingId(p.id);
    setEditDraft({
      name: p.name,
      employeeId: p.employeeId,
      department: p.department,
      company: p.company,
      tickets: p.tickets,
      weight: p.weight,
      color: p.color,
    });
  };

  const saveEditParticipant = (id: string) => {
    if (!editDraft || !editDraft.name.trim()) return;
    const safeTickets = Math.max(0, Number(editDraft.tickets) || 0);
    const safeWeight = Math.max(0.1, Number(editDraft.weight) || 1);
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) =>
        p.id === id
          ? {
              ...p,
              name: editDraft.name.trim(),
              employeeId: editDraft.employeeId.trim(),
              department: editDraft.department.trim(),
              company: editDraft.company.trim(),
              tickets: safeTickets,
              initialTickets: Math.max(p.initialTickets, safeTickets),
              weight: safeWeight,
              color: editDraft.color,
              enabled:
                safeTickets > 0 ? p.enabled : prev.settings.autoRemoveWinner ? false : p.enabled,
            }
          : p
      ),
    }));
    setEditingId(null);
    setEditDraft(null);
  };

  const handleDeleteParticipant = (id: string, name: string) => {
    if (!window.confirm(`Hapus peserta "${name}" dari daftar undian?`)) return;
    setState((prev) => ({
      ...prev,
      participants: prev.participants.filter((p) => p.id !== id),
    }));
  };

  const handleToggleParticipant = (id: string) => {
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) => {
        if (p.id !== id) return p;
        const nextEnabled = !p.enabled;
        const nextTickets =
          nextEnabled && p.tickets === 0 && prev.settings.autoRemoveWinner ? 1 : p.tickets;
        return { ...p, enabled: nextEnabled, tickets: nextTickets };
      }),
    }));
  };

  const handleRestoreAllParticipants = () => {
    if (!window.confirm("Aktifkan kembali semua peserta dan pulihkan kupon awal?")) return;
    setState((prev) => ({
      ...prev,
      participants: prev.participants.map((p) => ({
        ...p,
        tickets: Math.max(1, p.initialTickets),
        enabled: true,
      })),
    }));
  };

  const handleClearAllParticipants = () => {
    if (!window.confirm("Hapus SELURUH daftar peserta saat ini?")) return;
    setState((prev) => ({ ...prev, participants: [] }));
  };

  const handleResetDefaultParticipants = () => {
    if (!window.confirm("Muat ulang contoh daftar peserta bawaan?")) return;
    setState((prev) => ({
      ...prev,
      participants: createDefaultParticipants(),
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
      // Ignore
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
              <Users className="w-3 h-3" />
              Undian Peserta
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
              <span className="hidden md:inline">
                {isFullscreen ? "Keluar Fullscreen" : "Fullscreen"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div
        className={`relative z-10 flex-1 w-full mx-auto px-4 sm:px-6 py-4 ${
          presentationMode ? "max-w-6xl flex flex-col items-center justify-center" : "max-w-[1520px]"
        }`}
      >
        <div
          className={`grid gap-6 items-start ${
            presentationMode ? "grid-cols-1 w-full" : "lg:grid-cols-12"
          }`}
        >
          {/* LEFT / CENTER: WHEEL STAGE */}
          <section
            className={`flex flex-col items-center justify-center ${
              presentationMode ? "w-full py-1" : "lg:col-span-8"
            }`}
          >
            <div className="text-center mb-2">
              <div className="inline-flex items-center gap-2 text-[10.5px] uppercase tracking-[0.26em] text-[#D4AF37] font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Executive Lucky Draw</span>
              </div>
              <h1
                className={`font-display font-extrabold tracking-tight mt-0.5 ${
                  presentationMode ? "text-3xl sm:text-5xl" : "text-2xl sm:text-3xl"
                }`}
              >
                {state.eventTitle}
              </h1>
            </div>

            <SpinningWheelCanvas
              ref={wheelRef}
              segments={segments}
              spinDurationSec={state.settings.spinDurationSec}
              soundEnabled={state.settings.soundEnabled}
              showTicketsOnWheel={state.settings.showTicketsOnWheel}
              isSpinning={isSpinning}
              onSpinStart={handleSpinStart}
              onSpinComplete={handleSpinComplete}
              size={presentationMode ? 680 : 610}
            />

            {/* Primary Spin CTA */}
            <div className="mt-4 flex flex-col items-center w-full max-w-md">
              <LuxButton
                variant="gold"
                disabled={isSpinning || segments.length === 0}
                onClick={() => wheelRef.current?.spin()}
                className="w-full py-4 text-sm sm:text-base font-extrabold uppercase tracking-[0.2em] shadow-[0_12px_38px_rgba(212,175,55,0.3)]"
              >
                {isSpinning
                  ? "MENGUNDI PEMENANG..."
                  : segments.length === 0
                    ? "TIDAK ADA PESERTA AKTIF"
                    : "PUTAR UNDIAN SEKARANG"}
              </LuxButton>
            </div>
          </section>

          {/* RIGHT: COMPACT PARTICIPANTS, SETTINGS & WINNER HISTORY PANEL */}
          {!presentationMode && (
            <aside className="lg:col-span-4 space-y-3">
              <LuxCard variant="default" corners className="p-3.5">
                {/* Panel Tabs */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-subtle)] mb-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab("participants")}
                    className={`flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition-colors ${
                      activeTab === "participants"
                        ? "bg-[#D4AF37]/20 text-[#F3DC94] border border-[#D4AF37]/40"
                        : "text-[var(--text-secondary)] hover:text-white"
                    }`}
                  >
                    <Users className="w-3 h-3" />
                    <span>Peserta ({state.participants.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("settings")}
                    className={`flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition-colors ${
                      activeTab === "settings"
                        ? "bg-[#D4AF37]/20 text-[#F3DC94] border border-[#D4AF37]/40"
                        : "text-[var(--text-secondary)] hover:text-white"
                    }`}
                  >
                    <Settings2 className="w-3 h-3" />
                    <span>Aturan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className={`flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition-colors ${
                      activeTab === "history"
                        ? "bg-[#D4AF37]/20 text-[#F3DC94] border border-[#D4AF37]/40"
                        : "text-[var(--text-secondary)] hover:text-white"
                    }`}
                  >
                    <History className="w-3 h-3" />
                    <span>Riwayat ({state.history.length})</span>
                  </button>
                </div>

                {/* TAB 1: PARTICIPANTS (COPAS MASSAL + IMPORT EXCEL + SINGLE + FILTER/SORT A-Z) */}
                {activeTab === "participants" && (
                  <div className="space-y-3">
                    {/* Live Participant Total Stats Strip */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div className="p-2 rounded-md bg-[var(--bg-canvas)]/80 border border-[var(--border-subtle)] text-center">
                        <div className="text-[9px] uppercase tracking-wider text-[var(--text-secondary)]">
                          Total
                        </div>
                        <div className="font-mono-num text-base font-extrabold text-white">
                          {state.participants.length}
                        </div>
                      </div>
                      <div className="p-2 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-center">
                        <div className="text-[9px] uppercase tracking-wider text-emerald-300">
                          Aktif
                        </div>
                        <div className="font-mono-num text-base font-extrabold text-emerald-400">
                          {eligibleParticipants.length}
                        </div>
                      </div>
                      <div className="p-2 rounded-md bg-[#D4AF37]/10 border border-[#D4AF37]/25 text-center">
                        <div className="text-[9px] uppercase tracking-wider text-[#F3DC94]">
                          Menang
                        </div>
                        <div className="font-mono-num text-base font-extrabold text-[#F3DC94]">
                          {inactiveCount}
                        </div>
                      </div>
                    </div>

                    {/* Input Mode Selector: Copas Massal | Import Excel | Tambah Satuan */}
                    <div className="p-2.5 rounded-md bg-[var(--bg-canvas)]/75 border border-[var(--border-subtle)] space-y-2.5">
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-sm bg-[#060912] border border-[var(--border-subtle)]">
                        <button
                          type="button"
                          onClick={() => {
                            setAddMode("paste");
                            setImportFeedback(null);
                          }}
                          className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition ${
                            addMode === "paste"
                              ? "bg-[#D4AF37]/20 text-[#F3DC94]"
                              : "text-[var(--text-secondary)] hover:text-white"
                          }`}
                        >
                          <ClipboardPaste className="w-3 h-3" />
                          <span>Copas</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddMode("excel");
                            setImportFeedback(null);
                          }}
                          className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition ${
                            addMode === "excel"
                              ? "bg-[#D4AF37]/20 text-[#F3DC94]"
                              : "text-[var(--text-secondary)] hover:text-white"
                          }`}
                        >
                          <FileSpreadsheet className="w-3 h-3" />
                          <span>Excel</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAddMode("single");
                            setImportFeedback(null);
                          }}
                          className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition ${
                            addMode === "single"
                              ? "bg-[#D4AF37]/20 text-[#F3DC94]"
                              : "text-[var(--text-secondary)] hover:text-white"
                          }`}
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Satuan</span>
                        </button>
                      </div>

                      {/* MODE A: BULK COPY-PASTE */}
                      {addMode === "paste" && (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between text-[10.5px] text-[var(--text-secondary)]">
                            <span>1 baris = 1 peserta (bisa copas langsung dari Excel/WA)</span>
                            {bulkPreviewCount > 0 && (
                              <span className="font-mono-num text-[#F3DC94] font-semibold">
                                {bulkPreviewCount} terdeteksi
                              </span>
                            )}
                          </div>
                          <textarea
                            rows={3}
                            value={bulkText}
                            onChange={(e) => setBulkText(e.target.value)}
                            placeholder={"Format: Nama, ID, Bagian, PT (atau copas Excel)\nYudi Latif, EMP-106, IT, PT BPS\nSiti Aminah, EMP-107, Finance, PT BPS"}
                            className="w-full px-3 py-2 rounded-sm bg-[#0B101D] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-xs font-mono-num resize-y"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={bulkPreviewCount === 0}
                              onClick={() => handleApplyBulkPaste(false)}
                              className="py-2 px-3 rounded-sm lux-gold-gradient disabled:opacity-40 text-[#06080D] font-bold text-xs inline-flex items-center justify-center gap-1.5 hover:brightness-110 transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Tambah ({bulkPreviewCount})
                            </button>
                            <button
                              type="button"
                              disabled={bulkPreviewCount === 0}
                              onClick={() => handleApplyBulkPaste(true)}
                              className="py-2 px-3 rounded-sm bg-white/5 hover:bg-white/10 disabled:opacity-40 border border-[var(--border-subtle)] text-xs font-semibold transition"
                            >
                              Ganti Semua
                            </button>
                          </div>
                        </div>
                      )}

                      {/* MODE B: IMPORT EXCEL (.xlsx / .xls / .csv) */}
                      {addMode === "excel" && (
                        <div className="space-y-2.5">
                          <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                            Unggah file <strong>.xlsx / .xls / .csv</strong> dengan 4 kolom:{" "}
                            <span className="text-[#F3DC94]">Nama, ID, Bagian, PT</span>.
                          </div>

                          <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={excelReplaceMode}
                              onChange={(e) => setExcelReplaceMode(e.target.checked)}
                              className="accent-[#D4AF37]"
                            />
                            <span>Ganti seluruh daftar peserta lama saat import</span>
                          </label>

                          <input
                            ref={excelInputRef}
                            type="file"
                            accept=".xlsx,.xls,.csv"
                            onChange={handleExcelFileChange}
                            className="hidden"
                          />

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => excelInputRef.current?.click()}
                              className="py-2.5 px-3 rounded-sm lux-gold-gradient text-[#06080D] font-bold text-xs inline-flex items-center justify-center gap-1.5 hover:brightness-110 transition"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              Pilih File Excel
                            </button>
                            <button
                              type="button"
                              onClick={downloadParticipantTemplateXlsx}
                              className="py-2.5 px-3 rounded-sm bg-white/5 hover:bg-white/10 border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                            >
                              <Download className="w-3.5 h-3.5 text-[#F3DC94]" />
                              Template .xlsx
                            </button>
                          </div>
                        </div>
                      )}

                      {/* MODE C: SINGLE PARTICIPANT ADD (Nama, ID, Bagian, PT) */}
                      {addMode === "single" && (
                        <form onSubmit={handleAddSingle} className="space-y-2">
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={newName}
                              onChange={(e) => setNewName(e.target.value)}
                              placeholder="Nama *"
                              className="px-2.5 py-1.5 rounded-sm bg-[#0B101D] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-xs"
                              required
                            />
                            <input
                              type="text"
                              value={newEmpId}
                              onChange={(e) => setNewEmpId(e.target.value)}
                              placeholder="ID (mis. EMP-106)"
                              className="px-2.5 py-1.5 rounded-sm bg-[#0B101D] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-xs font-mono-num"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={newDept}
                              onChange={(e) => setNewDept(e.target.value)}
                              placeholder="Bagian / Department"
                              className="px-2.5 py-1.5 rounded-sm bg-[#0B101D] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-xs"
                            />
                            <input
                              type="text"
                              value={newCompany}
                              onChange={(e) => setNewCompany(e.target.value)}
                              placeholder="PT / Perusahaan"
                              className="px-2.5 py-1.5 rounded-sm bg-[#0B101D] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="color"
                              value={newColor}
                              onChange={(e) => setNewColor(e.target.value)}
                              className="w-8 h-7 rounded-sm bg-transparent border border-[var(--border-subtle)] cursor-pointer shrink-0"
                            />
                            <button
                              type="submit"
                              className="flex-1 h-7 rounded-sm lux-gold-gradient text-[#06080D] font-bold text-xs inline-flex items-center justify-center gap-1 hover:brightness-110 transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Tambah Peserta
                            </button>
                          </div>
                        </form>
                      )}

                      {importFeedback && (
                        <div
                          className={`text-[11px] px-2.5 py-1.5 rounded-sm border ${
                            importFeedback.type === "ok"
                              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                              : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                          }`}
                        >
                          {importFeedback.text}
                        </div>
                      )}
                    </div>

                    {/* Filter, Search & Sort A-Z / Z-A / Shuffle Bar */}
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Cari nama, ID, bagian, atau PT..."
                          className="w-full pl-8 pr-3 py-1.5 rounded-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus:border-[#D4AF37] outline-none text-xs"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {/* Status Filter Pills */}
                        <div className="inline-flex items-center gap-1">
                          {(
                            [
                              { id: "all", label: "Semua" },
                              { id: "active", label: "Aktif" },
                              { id: "inactive", label: "Menang" },
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setStatusFilter(f.id)}
                              className={`px-2 py-1 rounded-sm text-[10.5px] font-semibold border transition ${
                                statusFilter === f.id
                                  ? "bg-[#D4AF37]/20 border-[#D4AF37]/50 text-[#F3DC94]"
                                  : "bg-white/5 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white"
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>

                        {/* Sort A-Z / Z-A / Shuffle */}
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleSortWheelOrder("az")}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[10.5px] font-semibold border transition ${
                              sortOrder === "az"
                                ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                                : "bg-white/5 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white"
                            }`}
                            title="Urutkan A–Z"
                          >
                            <ArrowDownAZ className="w-3 h-3" />
                            <span>A–Z</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSortWheelOrder("za")}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[10.5px] font-semibold border transition ${
                              sortOrder === "za"
                                ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                                : "bg-white/5 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white"
                            }`}
                            title="Urutkan Z–A"
                          >
                            <ArrowUpZA className="w-3 h-3" />
                            <span>Z–A</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSortWheelOrder("shuffle")}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[10.5px] font-semibold border bg-white/5 border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[#F3DC94] transition"
                            title="Acak urutan peserta di roda"
                          >
                            <Shuffle className="w-3 h-3" />
                            <span>Acak</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Participant List */}
                    <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                      {filteredParticipants.length === 0 ? (
                        <div className="py-8 text-center text-xs text-[var(--text-secondary)] border border-dashed border-[var(--border-subtle)] rounded-md">
                          {state.participants.length === 0
                            ? "Daftar peserta kosong. Silakan copas nama atau import Excel di atas."
                            : "Tidak ada peserta yang cocok dengan filter pencarian."}
                        </div>
                      ) : (
                        filteredParticipants.map((p, idx) => {
                          const prob = probabilityById.get(p.id) ?? 0;
                          const isEditing = editingId === p.id && editDraft;

                          if (isEditing) {
                            return (
                              <div
                                key={p.id}
                                className="p-2.5 rounded-md bg-[#0E1526] border border-[#D4AF37]/50 space-y-2"
                              >
                                <div className="grid grid-cols-2 gap-1.5">
                                  <input
                                    type="text"
                                    value={editDraft.name}
                                    onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                                    className="px-2 py-1 rounded-sm bg-[#06080D] border border-[var(--border-subtle)] text-xs"
                                    placeholder="Nama"
                                  />
                                  <input
                                    type="text"
                                    value={editDraft.employeeId}
                                    onChange={(e) =>
                                      setEditDraft({ ...editDraft, employeeId: e.target.value })
                                    }
                                    className="px-2 py-1 rounded-sm bg-[#06080D] border border-[var(--border-subtle)] text-xs font-mono-num"
                                    placeholder="ID"
                                  />
                                  <input
                                    type="text"
                                    value={editDraft.department}
                                    onChange={(e) =>
                                      setEditDraft({ ...editDraft, department: e.target.value })
                                    }
                                    className="px-2 py-1 rounded-sm bg-[#06080D] border border-[var(--border-subtle)] text-xs"
                                    placeholder="Bagian"
                                  />
                                  <input
                                    type="text"
                                    value={editDraft.company}
                                    onChange={(e) =>
                                      setEditDraft({ ...editDraft, company: e.target.value })
                                    }
                                    className="px-2 py-1 rounded-sm bg-[#06080D] border border-[var(--border-subtle)] text-xs"
                                    placeholder="PT"
                                  />
                                </div>
                                <div className="grid grid-cols-3 gap-2">
                                  <div>
                                    <span className="text-[10px] text-[var(--text-secondary)]">Kupon</span>
                                    <input
                                      type="number"
                                      min={0}
                                      value={editDraft.tickets}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          tickets: Math.max(0, Number(e.target.value) || 0),
                                        })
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
                                    className="px-2 py-1 rounded-sm text-xs text-[var(--text-secondary)] hover:text-white"
                                  >
                                    Batal
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => saveEditParticipant(p.id)}
                                    className="px-3 py-1 rounded-sm bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold"
                                  >
                                    Simpan
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          const isActive = p.enabled && (!state.settings.autoRemoveWinner || p.tickets > 0);
                          return (
                            <div
                              key={p.id}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-md border transition-colors ${
                                isActive
                                  ? "bg-[var(--bg-canvas)]/70 border-[var(--border-subtle)]"
                                  : "bg-[var(--bg-canvas)]/30 border-[var(--border-subtle)]/50 opacity-55"
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleParticipant(p.id)}
                                  className="w-4 h-4 rounded-sm shrink-0 border border-white/30 flex items-center justify-center"
                                  style={{ backgroundColor: isActive ? p.color : "transparent" }}
                                  title={isActive ? "Nonaktifkan dari roda" : "Aktifkan di roda"}
                                >
                                  {isActive && <Check className="w-2.5 h-2.5 text-white" />}
                                </button>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold truncate">
                                    <span className="font-mono-num text-[var(--text-muted)] mr-1.5">
                                      {idx + 1}.
                                    </span>
                                    {p.name}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[10px] font-mono-num text-[var(--text-secondary)] truncate">
                                    {[p.employeeId, p.department, p.company].filter(Boolean).join(" • ") ||
                                      `${(prob * 100).toFixed(1)}%`}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => startEditParticipant(p)}
                                  className="p-1 rounded-sm text-[var(--text-secondary)] hover:text-[#F3DC94] hover:bg-white/5"
                                  title="Edit peserta"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteParticipant(p.id, p.name)}
                                  className="p-1 rounded-sm text-[var(--text-secondary)] hover:text-rose-400 hover:bg-rose-500/10"
                                  title="Hapus peserta"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Quick Maintenance Actions */}
                    <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={handleRestoreAllParticipants}
                        className="inline-flex items-center gap-1 text-[#F3DC94] hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Aktifkan Semua
                      </button>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={handleResetDefaultParticipants}
                          className="text-[var(--text-secondary)] hover:text-white"
                        >
                          Contoh Data
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAllParticipants}
                          className="text-rose-400 hover:underline"
                        >
                          Hapus Semua
                        </button>
                      </div>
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
                          <div className="text-xs font-semibold">
                            Otomatis Keluarkan Peserta Setelah Menang
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            Peserta yang kuponnya habis (0) otomatis hilang dari roda agar tidak menang dua kali.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={state.settings.autoRemoveWinner}
                          onChange={(e) =>
                            setState((prev) => ({
                              ...prev,
                              settings: { ...prev.settings, autoRemoveWinner: e.target.checked },
                            }))
                          }
                          className="mt-1 accent-[#D4AF37] w-4 h-4"
                        />
                      </label>

                      <label className="flex items-start justify-between gap-3 cursor-pointer pt-2.5 border-t border-[var(--border-subtle)]">
                        <div>
                          <div className="text-xs font-semibold">Tampilkan Jumlah Kupon di Roda</div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            Menampilkan label kecil jumlah kupon pada tiap segmen (saat peserta ≤ 40).
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={state.settings.showTicketsOnWheel}
                          onChange={(e) =>
                            setState((prev) => ({
                              ...prev,
                              settings: { ...prev.settings, showTicketsOnWheel: e.target.checked },
                            }))
                          }
                          className="mt-1 accent-[#D4AF37] w-4 h-4"
                        />
                      </label>
                    </div>

                    <div>
                      <label className="block text-[10.5px] uppercase tracking-[0.2em] text-[var(--text-secondary)] mb-1.5">
                        Mode Pembagian Probabilitas &amp; Segmen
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
                          <div className="text-xs font-bold">Merata / Bobot</div>
                          <div className="text-[10.5px] opacity-80 mt-0.5">
                            Peluang mengikuti bobot (default sama rata 1:1)
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setState((prev) => ({
                              ...prev,
                              settings: { ...prev.settings, probabilityMode: "tickets" },
                            }))
                          }
                          className={`p-3 rounded-md border text-left transition-colors ${
                            state.settings.probabilityMode === "tickets"
                              ? "bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#F3DC94]"
                              : "bg-[var(--bg-canvas)]/60 border-[var(--border-subtle)] text-[var(--text-secondary)]"
                          }`}
                        >
                          <div className="text-xs font-bold">Berdasarkan Kupon</div>
                          <div className="text-[10.5px] opacity-80 mt-0.5">
                            Semakin banyak kupon, semakin besar peluang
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
                        min={8}
                        max={25}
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
                      Seluruh daftar peserta, pengaturan, dan riwayat pemenang tersimpan otomatis di{" "}
                      <strong>localStorage</strong> browser ini (aman jika ter-refresh).
                    </div>
                  </div>
                )}

                {/* TAB 3: WINNER HISTORY & EXPORT */}
                {activeTab === "history" && (
                  <div className="space-y-4">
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
                                style={{ backgroundColor: log.color }}
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-bold truncate">{log.participantName}</div>
                                {(log.employeeId || log.department || log.company) && (
                                  <div className="text-[11px] text-[#F3DC94] mt-0.5 truncate">
                                    {[log.employeeId, log.department, log.company].filter(Boolean).join(" • ")}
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
                  style={{ backgroundColor: pendingWinner.participant.color }}
                >
                  <Trophy className="w-10 h-10 text-white drop-shadow" />
                </div>

                <div className="mt-5 text-[11px] uppercase tracking-[0.28em] text-[#D4AF37] font-bold">
                  Selamat • Pemenang Terpilih
                </div>

                <h2 className="font-display text-3xl sm:text-4xl font-extrabold lux-gold-text mt-2 leading-tight">
                  {pendingWinner.participant.name}
                </h2>

                {/* 3 Metadata Variables: ID, Bagian / Department, PT */}
                {(pendingWinner.participant.employeeId ||
                  pendingWinner.participant.department ||
                  pendingWinner.participant.company) && (
                  <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-center">
                    <div className="px-3 py-2.5 rounded-md bg-[var(--bg-canvas)]/75 border border-[var(--border-subtle)]">
                      <div className="text-[9.5px] uppercase tracking-[0.2em] text-[var(--text-secondary)]">
                        ID
                      </div>
                      <div className="font-mono-num text-sm font-bold text-[#F3DC94] mt-0.5 truncate">
                        {pendingWinner.participant.employeeId || "-"}
                      </div>
                    </div>
                    <div className="px-3 py-2.5 rounded-md bg-[var(--bg-canvas)]/75 border border-[var(--border-subtle)]">
                      <div className="text-[9.5px] uppercase tracking-[0.2em] text-[var(--text-secondary)]">
                        Bagian
                      </div>
                      <div className="text-sm font-bold text-white mt-0.5 truncate">
                        {pendingWinner.participant.department || "-"}
                      </div>
                    </div>
                    <div className="px-3 py-2.5 rounded-md bg-[var(--bg-canvas)]/75 border border-[var(--border-subtle)]">
                      <div className="text-[9.5px] uppercase tracking-[0.2em] text-[var(--text-secondary)]">
                        PT
                      </div>
                      <div className="text-sm font-bold text-emerald-300 mt-0.5 truncate">
                        {pendingWinner.participant.company || "-"}
                      </div>
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="mt-7 grid sm:grid-cols-2 gap-3">
                  <LuxButton
                    variant="gold"
                    onClick={() => commitWinnerDecision("continue", false)}
                    className="w-full py-3.5 text-xs font-extrabold uppercase tracking-[0.14em]"
                  >
                    Tutup &amp; Lanjut
                  </LuxButton>
                  <LuxButton
                    variant="outline"
                    onClick={() => {
                      setAutoCaptureProof(true);
                      setConfirmRemoveModal(true);
                    }}
                    className="w-full py-3.5 text-xs font-bold uppercase tracking-[0.14em] border-rose-500/45 text-rose-300 hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Peserta Ini
                  </LuxButton>
                </div>
              </LuxCard>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CONFIRMATION POPUP: REMOVE WINNER & DOWNLOAD PROOF CAPTURE */}
      <AnimatePresence>
        {pendingWinner && confirmRemoveModal && (
          <motion.div
            key="confirm-remove-winner-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 16 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0 }}
              className="w-full max-w-md"
            >
              <LuxCard variant="default" corners className="p-6 space-y-5 border-rose-500/40">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-lg bg-rose-500/15 border border-rose-500/40 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5 text-rose-400" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-extrabold text-white">
                      Konfirmasi Hapus Peserta
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                      Karyawan{" "}
                      <strong className="text-[#F3DC94]">{pendingWinner.participant.name}</strong>
                      {pendingWinner.participant.employeeId
                        ? ` (${pendingWinner.participant.employeeId})`
                        : ""}{" "}
                      akan <strong>dihapus dari daftar peserta undian</strong> agar tidak terpilih
                      kembali, dan data kemenangannya tetap tersimpan di Riwayat Pemenang.
                    </p>
                  </div>
                </div>

                {/* Proof Capture Download Toggle */}
                <label className="flex items-start gap-3 p-3.5 rounded-md bg-[#D4AF37]/10 border border-[#D4AF37]/35 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoCaptureProof}
                    onChange={(e) => setAutoCaptureProof(e.target.checked)}
                    className="mt-0.5 accent-[#D4AF37] w-4 h-4 shrink-0"
                  />
                  <div className="text-xs">
                    <div className="font-bold text-[#F3DC94] flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Unduh Bukti Capture Pemenang (.PNG)</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      Otomatis menyimpan sertifikat gambar bukti pemenang (Nama, ID, Bagian, PT &amp;
                      waktu undian) ke perangkat Anda.
                    </div>
                  </div>
                </label>

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <LuxButton
                    variant="outline"
                    disabled={capturingProof}
                    onClick={() => setConfirmRemoveModal(false)}
                    className="w-full py-3 text-xs font-semibold uppercase tracking-wider"
                  >
                    Batal
                  </LuxButton>
                  <LuxButton
                    variant="gold"
                    disabled={capturingProof}
                    onClick={() => commitWinnerDecision("remove", autoCaptureProof)}
                    className="w-full py-3 text-xs font-extrabold uppercase tracking-wider"
                  >
                    {capturingProof
                      ? "Mengunduh..."
                      : autoCaptureProof
                        ? "Unduh Bukti & Hapus"
                        : "Ya, Hapus Peserta"}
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
