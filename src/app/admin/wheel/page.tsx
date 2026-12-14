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
    const colors = ["#1E2D45", "#C99A2E", "#1E7E45", "#1D6FA5", "#C9701B"];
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
    <main className="font-java-enterprise min-h-screen flex flex-col bg-[#EEF2F7] text-[#0F172A]">
      {/* Enterprise Deep Navy Top Bar with Crisp Gold Bottom Accent */}
      <header className="sticky top-0 z-30 bg-[#1E2D45] text-white border-b-[3px] border-[#C99A2E] shadow-sm">
        <div className="max-w-[1520px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {!presentationMode && (
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-slate-100 transition-colors shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Portal Admin</span>
              </Link>
            )}
            <BrandMark size="sm" />
            <div className="hidden md:flex items-center gap-2 pl-2 border-l border-white/15 min-w-0">
              <span className="text-xs font-semibold text-slate-200 truncate">
                BPS Lucky Wheel — Undian Peserta Resmi
              </span>
            </div>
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
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer ${
                state.settings.soundEnabled
                  ? "bg-[#1E7E45]/25 border-[#34D399]/40 text-emerald-200"
                  : "bg-white/10 border-white/15 text-slate-300"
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
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer ${
                presentationMode
                  ? "bg-[#C99A2E] border-[#E8C86B] text-[#0F172A] font-semibold"
                  : "bg-white/10 hover:bg-white/15 border-white/15 text-slate-100"
              }`}
              title="Sembunyikan panel pengaturan untuk tampilan proyektor/TV"
            >
              {presentationMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {presentationMode ? "Tampilkan Panel" : "Mode Proyektor"}
              </span>
            </button>

            {/* Fullscreen API Button */}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-slate-100 transition-colors cursor-pointer"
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

      {/* Main Enterprise Workspace */}
      <div
        className={`flex-1 w-full mx-auto px-4 sm:px-6 py-4 ${
          presentationMode ? "max-w-6xl flex flex-col items-center justify-center" : "max-w-[1520px]"
        }`}
      >
        <div
          className={`grid gap-5 items-start ${
            presentationMode ? "grid-cols-1 w-full" : "lg:grid-cols-12"
          }`}
        >
          {/* LEFT / CENTER: ENTERPRISE WHEEL STAGE CARD */}
          <section
            className={`bg-white border border-[#CBD5E1] border-t-[3px] border-t-[#1E2D45] rounded-sm shadow-[0_1px_4px_rgba(15,23,42,0.06)] px-5 py-5 flex flex-col items-center justify-center ${
              presentationMode ? "w-full py-6" : "lg:col-span-8"
            }`}
          >
            <div className="w-full flex flex-col items-center text-center mb-2">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-[#1D6FA5]">
                Executive Lucky Draw System
              </span>
              <h1
                className={`font-display font-extrabold tracking-tight text-[#0F172A] mt-0.5 ${
                  presentationMode ? "text-3xl sm:text-4xl" : "text-xl sm:text-2xl"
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
              <button
                type="button"
                disabled={isSpinning || segments.length === 0}
                onClick={() => wheelRef.current?.spin()}
                className="w-full py-3.5 px-6 rounded-sm bg-[#1E2D45] hover:bg-[#162235] disabled:opacity-45 disabled:cursor-not-allowed text-white font-bold text-sm sm:text-base uppercase tracking-[0.18em] border-b-[3px] border-[#C99A2E] shadow-md transition-all active:translate-y-px cursor-pointer"
              >
                {isSpinning
                  ? "MENGUNDI PEMENANG..."
                  : segments.length === 0
                    ? "TIDAK ADA PESERTA AKTIF"
                    : "PUTAR UNDIAN SEKARANG"}
              </button>
            </div>
          </section>

          {/* RIGHT: COMPACT ENTERPRISE SIDE PANEL */}
          {!presentationMode && (
            <aside className="lg:col-span-4 space-y-3">
              <div className="bg-white border border-[#CBD5E1] border-t-[3px] border-t-[#1D6FA5] rounded-sm shadow-[0_1px_4px_rgba(15,23,42,0.06)] overflow-hidden">
                {/* Enterprise Bottom-Bordered Navigation Tabs (matching capture) */}
                <div className="grid grid-cols-3 border-b border-[#D8E0EA] bg-[#F8FAFC]">
                  <button
                    type="button"
                    onClick={() => setActiveTab("participants")}
                    className={`flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                      activeTab === "participants"
                        ? "border-[#1D6FA5] bg-white text-[#1D6FA5]"
                        : "border-transparent text-[#475569] hover:text-[#0F172A] hover:bg-slate-100/60"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Peserta ({state.participants.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("settings")}
                    className={`flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                      activeTab === "settings"
                        ? "border-[#1D6FA5] bg-white text-[#1D6FA5]"
                        : "border-transparent text-[#475569] hover:text-[#0F172A] hover:bg-slate-100/60"
                    }`}
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Aturan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className={`flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-semibold border-b-2 transition-colors cursor-pointer ${
                      activeTab === "history"
                        ? "border-[#1D6FA5] bg-white text-[#1D6FA5]"
                        : "border-transparent text-[#475569] hover:text-[#0F172A] hover:bg-slate-100/60"
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Riwayat ({state.history.length})</span>
                  </button>
                </div>

                <div className="p-3.5">
                  {/* TAB 1: PARTICIPANTS */}
                  {activeTab === "participants" && (
                    <div className="space-y-3">
                      {/* 3 Enterprise KPI Stat Tiles (matching PR/GR/PI cards in capture) */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-2.5 rounded-sm bg-white border border-[#D8E0EA] border-t-2 border-t-[#1E2D45]">
                          <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#64748B]">
                            Total
                          </div>
                          <div className="font-mono-num text-lg font-extrabold text-[#1D6FA5] mt-0.5">
                            {state.participants.length}
                          </div>
                          <div className="h-[2.5px] w-full bg-[#1D6FA5] mt-1.5 rounded-full" />
                        </div>
                        <div className="p-2.5 rounded-sm bg-white border border-[#D8E0EA] border-t-2 border-t-[#1E7E45]">
                          <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#64748B]">
                            Aktif
                          </div>
                          <div className="font-mono-num text-lg font-extrabold text-[#1E7E45] mt-0.5">
                            {eligibleParticipants.length}
                          </div>
                          <div className="h-[2.5px] w-full bg-[#1E7E45] mt-1.5 rounded-full" />
                        </div>
                        <div className="p-2.5 rounded-sm bg-white border border-[#D8E0EA] border-t-2 border-t-[#C9701B]">
                          <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#64748B]">
                            Menang
                          </div>
                          <div className="font-mono-num text-lg font-extrabold text-[#C9701B] mt-0.5">
                            {inactiveCount}
                          </div>
                          <div className="h-[2.5px] w-full bg-[#C9701B] mt-1.5 rounded-full" />
                        </div>
                      </div>

                      {/* Input Mode Box */}
                      <div className="p-2.5 rounded-sm bg-[#F8FAFC] border border-[#D8E0EA] space-y-2.5">
                        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-sm bg-[#E2E8F0]/70">
                          <button
                            type="button"
                            onClick={() => {
                              setAddMode("paste");
                              setImportFeedback(null);
                            }}
                            className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition cursor-pointer ${
                              addMode === "paste"
                                ? "bg-white text-[#1E2D45] shadow-xs"
                                : "text-[#475569] hover:text-[#0F172A]"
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
                            className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition cursor-pointer ${
                              addMode === "excel"
                                ? "bg-white text-[#1E2D45] shadow-xs"
                                : "text-[#475569] hover:text-[#0F172A]"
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
                            className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-sm text-[11px] font-semibold transition cursor-pointer ${
                              addMode === "single"
                                ? "bg-white text-[#1E2D45] shadow-xs"
                                : "text-[#475569] hover:text-[#0F172A]"
                            }`}
                          >
                            <UserPlus className="w-3 h-3" />
                            <span>Satuan</span>
                          </button>
                        </div>

                        {/* MODE A: BULK COPY-PASTE */}
                        {addMode === "paste" && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-[10.5px] text-[#64748B]">
                              <span>1 baris = 1 peserta (copas dari Excel/WA)</span>
                              {bulkPreviewCount > 0 && (
                                <span className="font-mono-num text-[#1D6FA5] font-bold">
                                  {bulkPreviewCount} terdeteksi
                                </span>
                              )}
                            </div>
                            <textarea
                              rows={3}
                              value={bulkText}
                              onChange={(e) => setBulkText(e.target.value)}
                              placeholder={"Format: Nama, ID, Bagian, PT (atau copas Excel)\nYudi Latif, EMP-106, IT, PT BPS\nSiti Aminah, EMP-107, Finance, PT BPS"}
                              className="w-full px-2.5 py-2 rounded-sm bg-white border border-[#CBD5E1] focus:border-[#1D6FA5] focus:ring-1 focus:ring-[#1D6FA5]/30 outline-none text-xs font-mono-num text-[#0F172A] placeholder:text-[#94A3B8] resize-y"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                disabled={bulkPreviewCount === 0}
                                onClick={() => handleApplyBulkPaste(false)}
                                className="py-1.5 px-3 rounded-sm bg-[#1E2D45] hover:bg-[#162235] disabled:opacity-40 text-white font-semibold text-xs inline-flex items-center justify-center gap-1 transition cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Tambah ({bulkPreviewCount})
                              </button>
                              <button
                                type="button"
                                disabled={bulkPreviewCount === 0}
                                onClick={() => handleApplyBulkPaste(true)}
                                className="py-1.5 px-3 rounded-sm bg-white hover:bg-slate-100 disabled:opacity-40 border border-[#CBD5E1] text-[#334155] text-xs font-semibold transition cursor-pointer"
                              >
                                Ganti Semua
                              </button>
                            </div>
                          </div>
                        )}

                        {/* MODE B: IMPORT EXCEL */}
                        {addMode === "excel" && (
                          <div className="space-y-2">
                            <div className="text-[11px] text-[#475569] leading-relaxed">
                              Unggah file <strong>.xlsx / .xls / .csv</strong> dengan 4 kolom:{" "}
                              <span className="font-semibold text-[#1E2D45]">Nama, ID, Bagian, PT</span>.
                            </div>

                            <label className="flex items-center gap-2 text-[11px] text-[#475569] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={excelReplaceMode}
                                onChange={(e) => setExcelReplaceMode(e.target.checked)}
                                className="accent-[#1D6FA5]"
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
                                className="py-2 px-3 rounded-sm bg-[#1E2D45] hover:bg-[#162235] text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                              >
                                <Upload className="w-3.5 h-3.5" />
                                Pilih File Excel
                              </button>
                              <button
                                type="button"
                                onClick={downloadParticipantTemplateXlsx}
                                className="py-2 px-3 rounded-sm bg-white hover:bg-slate-100 border border-[#CBD5E1] text-[#1E2D45] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5 text-[#1D6FA5]" />
                                Template .xlsx
                              </button>
                            </div>
                          </div>
                        )}

                        {/* MODE C: SINGLE ADD */}
                        {addMode === "single" && (
                          <form onSubmit={handleAddSingle} className="space-y-2">
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                value={newName}
                                onChange={(e) => setNewName(e.target.value)}
                                placeholder="Nama *"
                                className="px-2.5 py-1.5 rounded-sm bg-white border border-[#CBD5E1] focus:border-[#1D6FA5] outline-none text-xs text-[#0F172A]"
                                required
                              />
                              <input
                                type="text"
                                value={newEmpId}
                                onChange={(e) => setNewEmpId(e.target.value)}
                                placeholder="ID (mis. EMP-106)"
                                className="px-2.5 py-1.5 rounded-sm bg-white border border-[#CBD5E1] focus:border-[#1D6FA5] outline-none text-xs font-mono-num text-[#0F172A]"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                value={newDept}
                                onChange={(e) => setNewDept(e.target.value)}
                                placeholder="Bagian / Department"
                                className="px-2.5 py-1.5 rounded-sm bg-white border border-[#CBD5E1] focus:border-[#1D6FA5] outline-none text-xs text-[#0F172A]"
                              />
                              <input
                                type="text"
                                value={newCompany}
                                onChange={(e) => setNewCompany(e.target.value)}
                                placeholder="PT / Perusahaan"
                                className="px-2.5 py-1.5 rounded-sm bg-white border border-[#CBD5E1] focus:border-[#1D6FA5] outline-none text-xs text-[#0F172A]"
                              />
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="color"
                                value={newColor}
                                onChange={(e) => setNewColor(e.target.value)}
                                className="w-8 h-7 rounded-sm bg-white border border-[#CBD5E1] cursor-pointer shrink-0"
                              />
                              <button
                                type="submit"
                                className="flex-1 h-7 rounded-sm bg-[#1E2D45] hover:bg-[#162235] text-white font-semibold text-xs inline-flex items-center justify-center gap-1 transition cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Tambah Peserta
                              </button>
                            </div>
                          </form>
                        )}

                        {importFeedback && (
                          <div
                            className={`text-[11px] px-2.5 py-1.5 rounded-sm border font-medium ${
                              importFeedback.type === "ok"
                                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                : "bg-rose-50 border-rose-200 text-rose-800"
                            }`}
                          >
                            {importFeedback.text}
                          </div>
                        )}
                      </div>

                      {/* Search, Filter & Sort Bar */}
                      <div className="space-y-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Cari nama, ID, bagian, atau PT..."
                            className="w-full pl-8 pr-3 py-1.5 rounded-sm bg-white border border-[#CBD5E1] focus:border-[#1D6FA5] outline-none text-xs text-[#0F172A]"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1.5">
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
                                className={`px-2 py-1 rounded-sm text-[10.5px] font-semibold border transition cursor-pointer ${
                                  statusFilter === f.id
                                    ? "bg-[#1E2D45] border-[#1E2D45] text-white"
                                    : "bg-white border-[#CBD5E1] text-[#475569] hover:bg-slate-50"
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>

                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleSortWheelOrder("az")}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[10.5px] font-semibold border transition cursor-pointer ${
                                sortOrder === "az"
                                  ? "bg-[#1D6FA5] border-[#1D6FA5] text-white"
                                  : "bg-white border-[#CBD5E1] text-[#475569] hover:bg-slate-50"
                              }`}
                              title="Urutkan A–Z"
                            >
                              <ArrowDownAZ className="w-3 h-3" />
                              <span>A–Z</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSortWheelOrder("za")}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[10.5px] font-semibold border transition cursor-pointer ${
                                sortOrder === "za"
                                  ? "bg-[#1D6FA5] border-[#1D6FA5] text-white"
                                  : "bg-white border-[#CBD5E1] text-[#475569] hover:bg-slate-50"
                              }`}
                              title="Urutkan Z–A"
                            >
                              <ArrowUpZA className="w-3 h-3" />
                              <span>Z–A</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSortWheelOrder("shuffle")}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[10.5px] font-semibold border bg-white border-[#CBD5E1] text-[#475569] hover:bg-slate-50 hover:text-[#0F172A] transition cursor-pointer"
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
                          <div className="py-8 text-center text-xs text-[#64748B] border border-dashed border-[#CBD5E1] rounded-sm bg-[#F8FAFC]">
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
                                  className="p-2.5 rounded-sm bg-[#F8FAFC] border border-[#1D6FA5] space-y-2"
                                >
                                  <div className="grid grid-cols-2 gap-1.5">
                                    <input
                                      type="text"
                                      value={editDraft.name}
                                      onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                                      className="px-2 py-1 rounded-sm bg-white border border-[#CBD5E1] text-xs text-[#0F172A]"
                                      placeholder="Nama"
                                    />
                                    <input
                                      type="text"
                                      value={editDraft.employeeId}
                                      onChange={(e) =>
                                        setEditDraft({ ...editDraft, employeeId: e.target.value })
                                      }
                                      className="px-2 py-1 rounded-sm bg-white border border-[#CBD5E1] text-xs font-mono-num text-[#0F172A]"
                                      placeholder="ID"
                                    />
                                    <input
                                      type="text"
                                      value={editDraft.department}
                                      onChange={(e) =>
                                        setEditDraft({ ...editDraft, department: e.target.value })
                                      }
                                      className="px-2 py-1 rounded-sm bg-white border border-[#CBD5E1] text-xs text-[#0F172A]"
                                      placeholder="Bagian"
                                    />
                                    <input
                                      type="text"
                                      value={editDraft.company}
                                      onChange={(e) =>
                                        setEditDraft({ ...editDraft, company: e.target.value })
                                      }
                                      className="px-2 py-1 rounded-sm bg-white border border-[#CBD5E1] text-xs text-[#0F172A]"
                                      placeholder="PT"
                                    />
                                  </div>
                                  <div className="grid grid-cols-3 gap-2">
                                    <div>
                                      <span className="text-[10px] text-[#64748B]">Kupon</span>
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
                                        className="w-full px-2 py-1 rounded-sm bg-white border border-[#CBD5E1] font-mono-num text-xs text-[#0F172A]"
                                      />
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-[#64748B]">Bobot</span>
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
                                        className="w-full px-2 py-1 rounded-sm bg-white border border-[#CBD5E1] font-mono-num text-xs text-[#0F172A]"
                                      />
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-[#64748B]">Warna</span>
                                      <input
                                        type="color"
                                        value={editDraft.color}
                                        onChange={(e) => setEditDraft({ ...editDraft, color: e.target.value })}
                                        className="w-full h-7 rounded-sm bg-white border border-[#CBD5E1] cursor-pointer"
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
                                      className="px-2 py-1 rounded-sm text-xs text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => saveEditParticipant(p.id)}
                                      className="px-3 py-1 rounded-sm bg-[#1E7E45] text-white text-xs font-semibold cursor-pointer"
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
                                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm border transition-colors ${
                                  isActive
                                    ? "bg-white border-[#E2E8F0] hover:border-[#CBD5E1]"
                                    : "bg-slate-50 border-[#E2E8F0]/70 opacity-60"
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleParticipant(p.id)}
                                    className="w-4 h-4 rounded-sm shrink-0 border border-slate-300 flex items-center justify-center cursor-pointer"
                                    style={{ backgroundColor: isActive ? p.color : "#FFFFFF" }}
                                    title={isActive ? "Nonaktifkan dari roda" : "Aktifkan di roda"}
                                  >
                                    {isActive && <Check className="w-2.5 h-2.5 text-white" />}
                                  </button>
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-[#0F172A] truncate">
                                      <span className="font-mono-num text-[#94A3B8] mr-1.5">
                                        {idx + 1}.
                                      </span>
                                      {p.name}
                                    </div>
                                    <div className="text-[10px] font-mono-num text-[#64748B] truncate">
                                      {[p.employeeId, p.department, p.company].filter(Boolean).join(" • ") ||
                                        `${(prob * 100).toFixed(1)}%`}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => startEditParticipant(p)}
                                    className="p-1 rounded-sm text-[#64748B] hover:text-[#1D6FA5] hover:bg-slate-100 cursor-pointer"
                                    title="Edit peserta"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteParticipant(p.id, p.name)}
                                    className="p-1 rounded-sm text-[#64748B] hover:text-[#B8242E] hover:bg-rose-50 cursor-pointer"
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
                      <div className="pt-2 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={handleRestoreAllParticipants}
                          className="inline-flex items-center gap-1 font-semibold text-[#1D6FA5] hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Aktifkan Semua
                        </button>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={handleResetDefaultParticipants}
                            className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                          >
                            Contoh Data
                          </button>
                          <button
                            type="button"
                            onClick={handleClearAllParticipants}
                            className="font-semibold text-[#B8242E] hover:underline cursor-pointer"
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
                        <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#475569] mb-1.5">
                          Judul Acara di Layar Undian
                        </label>
                        <input
                          type="text"
                          value={state.eventTitle}
                          onChange={(e) => setState((prev) => ({ ...prev, eventTitle: e.target.value }))}
                          className="w-full px-3 py-2 rounded-sm bg-white border border-[#CBD5E1] focus:border-[#1D6FA5] outline-none text-sm text-[#0F172A]"
                        />
                      </div>

                      <div className="p-3 rounded-sm bg-[#F8FAFC] border border-[#D8E0EA] space-y-3">
                        <label className="flex items-start justify-between gap-3 cursor-pointer">
                          <div>
                            <div className="text-xs font-semibold text-[#0F172A]">
                              Otomatis Keluarkan Peserta Setelah Menang
                            </div>
                            <div className="text-[11px] text-[#64748B] mt-0.5">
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
                            className="mt-1 accent-[#1D6FA5] w-4 h-4"
                          />
                        </label>

                        <label className="flex items-start justify-between gap-3 cursor-pointer pt-2.5 border-t border-[#E2E8F0]">
                          <div>
                            <div className="text-xs font-semibold text-[#0F172A]">
                              Tampilkan Jumlah Kupon di Roda
                            </div>
                            <div className="text-[11px] text-[#64748B] mt-0.5">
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
                            className="mt-1 accent-[#1D6FA5] w-4 h-4"
                          />
                        </label>
                      </div>

                      <div>
                        <label className="block text-[10.5px] font-bold uppercase tracking-wider text-[#475569] mb-1.5">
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
                            className={`p-2.5 rounded-sm border text-left transition-colors cursor-pointer ${
                              state.settings.probabilityMode === "weight"
                                ? "bg-[#F0F6FC] border-[#1D6FA5] text-[#1E2D45]"
                                : "bg-white border-[#CBD5E1] text-[#64748B]"
                            }`}
                          >
                            <div className="text-xs font-bold">Merata / Bobot</div>
                            <div className="text-[10.5px] opacity-80 mt-0.5">
                              Peluang mengikuti bobot (default 1:1)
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
                            className={`p-2.5 rounded-sm border text-left transition-colors cursor-pointer ${
                              state.settings.probabilityMode === "tickets"
                                ? "bg-[#F0F6FC] border-[#1D6FA5] text-[#1E2D45]"
                                : "bg-white border-[#CBD5E1] text-[#64748B]"
                            }`}
                          >
                            <div className="text-xs font-bold">Berdasarkan Kupon</div>
                            <div className="text-[10.5px] opacity-80 mt-0.5">
                              Semakin banyak kupon, peluang makin besar
                            </div>
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="text-[#475569] uppercase tracking-wider text-[10.5px] font-bold">
                            Durasi Putaran Roda
                          </span>
                          <span className="font-mono-num font-bold text-[#1D6FA5]">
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
                          className="w-full accent-[#1D6FA5]"
                        />
                      </div>

                      <div className="p-3 rounded-sm bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                        Seluruh daftar peserta, pengaturan, dan riwayat pemenang tersimpan otomatis di{" "}
                        <strong>localStorage</strong> browser ini (aman jika ter-refresh).
                      </div>
                    </div>
                  )}

                  {/* TAB 3: WINNER HISTORY & EXPORT */}
                  {activeTab === "history" && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          disabled={state.history.length === 0}
                          onClick={handleCopyHistory}
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sm bg-white hover:bg-slate-50 disabled:opacity-40 border border-[#CBD5E1] text-[#1E2D45] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          {copiedHistory ? (
                            <Check className="w-3.5 h-3.5 text-[#1E7E45]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#475569]" />
                          )}
                          <span>{copiedHistory ? "Tersalin" : "Salin"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={state.history.length === 0}
                          onClick={() => exportWheelHistoryToCsv(state.history, state.eventTitle)}
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sm bg-white hover:bg-slate-50 disabled:opacity-40 border border-[#CBD5E1] text-[#1E2D45] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#1D6FA5]" />
                          <span>CSV</span>
                        </button>
                        <button
                          type="button"
                          disabled={state.history.length === 0}
                          onClick={() => exportWheelHistoryToXlsx(state.history, state.eventTitle)}
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-sm bg-[#1E7E45] hover:bg-[#176537] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>Excel</span>
                        </button>
                      </div>

                      {state.history.length === 0 ? (
                        <div className="py-10 text-center text-xs text-[#64748B] border border-dashed border-[#CBD5E1] rounded-sm bg-[#F8FAFC]">
                          Belum ada undian yang dilakukan. Putar roda untuk mencatat riwayat pemenang.
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
                          {state.history.map((log) => (
                            <div
                              key={log.id}
                              className="p-2.5 rounded-sm bg-[#F8FAFC] border border-[#E2E8F0] flex items-start gap-2.5"
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0"
                                style={{ backgroundColor: log.color }}
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#0F172A] truncate">
                                  {log.participantName}
                                </div>
                                {(log.employeeId || log.department || log.company) && (
                                  <div className="text-[11px] font-medium text-[#1D6FA5] mt-0.5 truncate">
                                    {[log.employeeId, log.department, log.company].filter(Boolean).join(" • ")}
                                  </div>
                                )}
                                <div className="text-[10px] font-mono-num text-[#64748B] mt-0.5">
                                  Putaran #{log.roundNumber} • {formatWinnerTimestamp(log.drawnAt)}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {state.history.length > 0 && (
                        <div className="pt-2 border-t border-[#E2E8F0] flex justify-end">
                          <button
                            type="button"
                            onClick={handleClearHistory}
                            className="text-[11px] font-semibold text-[#B8242E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            Bersihkan Riwayat
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </aside>
          )}
        </div>
      </div>

      {/* ENTERPRISE WINNER ANNOUNCEMENT MODAL */}
      <AnimatePresence>
        {pendingWinner && (
          <motion.div
            key="winner-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/70 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0, y: 18 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ type: "spring", stiffness: 280, damping: 24 }}
              className="w-full max-w-lg bg-white border border-[#CBD5E1] rounded-sm shadow-2xl overflow-hidden"
            >
              {/* Deep Navy Modal Banner + Gold Bar */}
              <div className="bg-[#1E2D45] px-6 py-4 flex items-center justify-between border-b-[3px] border-[#C99A2E]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-sm bg-[#C99A2E] flex items-center justify-center">
                    <Trophy className="w-4 h-4 text-[#0F172A]" />
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#E8C86B]">
                      Selamat • Pemenang Terpilih
                    </div>
                    <div className="text-xs font-semibold text-slate-200">{state.eventTitle}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => commitWinnerDecision("continue", false)}
                  className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                  title="Tutup & Lanjut"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-7 text-center">
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-[#0F172A] leading-tight">
                  {pendingWinner.participant.name}
                </h2>
                <div className="w-24 h-1 bg-[#C99A2E] mx-auto mt-3 rounded-full" />

                {/* 3 Metadata Variables: ID, Bagian, PT */}
                {(pendingWinner.participant.employeeId ||
                  pendingWinner.participant.department ||
                  pendingWinner.participant.company) && (
                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-center">
                    <div className="px-3 py-3 rounded-sm bg-[#F8FAFC] border border-[#D8E0EA] border-t-2 border-t-[#1D6FA5]">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#64748B]">
                        ID
                      </div>
                      <div className="font-mono-num text-sm font-bold text-[#0F172A] mt-1 truncate">
                        {pendingWinner.participant.employeeId || "-"}
                      </div>
                    </div>
                    <div className="px-3 py-3 rounded-sm bg-[#F8FAFC] border border-[#D8E0EA] border-t-2 border-t-[#C99A2E]">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#64748B]">
                        Bagian
                      </div>
                      <div className="text-sm font-bold text-[#0F172A] mt-1 truncate">
                        {pendingWinner.participant.department || "-"}
                      </div>
                    </div>
                    <div className="px-3 py-3 rounded-sm bg-[#F8FAFC] border border-[#D8E0EA] border-t-2 border-t-[#1E7E45]">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#64748B]">
                        PT
                      </div>
                      <div className="text-sm font-bold text-[#1E7E45] mt-1 truncate">
                        {pendingWinner.participant.company || "-"}
                      </div>
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="mt-7 grid sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => commitWinnerDecision("continue", false)}
                    className="w-full py-3 px-4 rounded-sm bg-[#1E2D45] hover:bg-[#162235] text-white text-xs font-bold uppercase tracking-[0.14em] border-b-2 border-[#C99A2E] transition cursor-pointer"
                  >
                    Tutup &amp; Lanjut
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoCaptureProof(true);
                      setConfirmRemoveModal(true);
                    }}
                    className="w-full py-3 px-4 rounded-sm bg-rose-50 hover:bg-rose-100 border border-rose-300 text-[#B8242E] text-xs font-bold uppercase tracking-[0.14em] inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Peserta Ini
                  </button>
                </div>
              </div>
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
            className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0F172A]/75 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 14 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.94, opacity: 0 }}
              className="w-full max-w-md bg-white border border-[#CBD5E1] border-t-[3px] border-t-[#B8242E] rounded-sm shadow-2xl p-6 space-y-5"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-sm bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-[#B8242E]" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#0F172A]">
                    Konfirmasi Hapus Peserta
                  </h3>
                  <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                    Karyawan{" "}
                    <strong className="text-[#0F172A]">{pendingWinner.participant.name}</strong>
                    {pendingWinner.participant.employeeId
                      ? ` (${pendingWinner.participant.employeeId})`
                      : ""}{" "}
                    akan <strong>dihapus dari daftar peserta undian</strong> agar tidak terpilih
                    kembali, dan data kemenangannya tetap tersimpan di Riwayat Pemenang.
                  </p>
                </div>
              </div>

              {/* Proof Capture Download Toggle */}
              <label className="flex items-start gap-3 p-3.5 rounded-sm bg-[#F0F6FC] border border-[#BFD8EE] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCaptureProof}
                  onChange={(e) => setAutoCaptureProof(e.target.checked)}
                  className="mt-0.5 accent-[#1D6FA5] w-4 h-4 shrink-0"
                />
                <div className="text-xs">
                  <div className="font-bold text-[#1E2D45] flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[#1D6FA5]" />
                    <span>Unduh Bukti Capture Pemenang (.PNG)</span>
                  </div>
                  <div className="text-[11px] text-[#475569] mt-0.5">
                    Otomatis menyimpan sertifikat gambar bukti pemenang (Nama, ID, Bagian, PT &amp;
                    waktu undian) ke perangkat Anda.
                  </div>
                </div>
              </label>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={capturingProof}
                  onClick={() => setConfirmRemoveModal(false)}
                  className="w-full py-2.5 px-4 rounded-sm bg-white hover:bg-slate-50 border border-[#CBD5E1] text-[#334155] text-xs font-semibold uppercase tracking-wider transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={capturingProof}
                  onClick={() => commitWinnerDecision("remove", autoCaptureProof)}
                  className="w-full py-2.5 px-4 rounded-sm bg-[#1E2D45] hover:bg-[#162235] disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider border-b-2 border-[#C99A2E] transition cursor-pointer"
                >
                  {capturingProof
                    ? "Mengunduh..."
                    : autoCaptureProof
                      ? "Unduh Bukti & Hapus"
                      : "Ya, Hapus Peserta"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
