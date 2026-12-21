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
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderOpen,
  History,
  Link2,
  Maximize2,
  Minimize2,
  Monitor,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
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
import { WheelTemplateModal } from "@/components/WheelTemplateModal";
import { broadcastWheelStageState } from "@/hooks/useWheelSync";
import { soundEngine } from "@/lib/sound";
import {
  LUX_WHEEL_COLORS,
  WheelActiveSpin,
  WheelLiveState,
  WheelParticipant,
  WheelPersistedState,
  WheelTemplate,
  WheelTemplateSummary,
  buildWinnerHistoryText,
  computeWheelSegments,
  createDefaultParticipants,
  createInitialWheelLiveState,
  downloadParticipantTemplateXlsx,
  downloadWinnerProofPng,
  exportParticipantsToXlsx,
  exportWheelHistoryToCsv,
  exportWheelHistoryToXlsx,
  formatWinnerTimestamp,
  getEligibleParticipants,
  loadWheelState,
  parseBulkParticipants,
  parseParticipantsFromExcelBuffer,
  saveWheelState,
  toWheelStagePublicState,
} from "@/lib/wheel";

type SidebarTab = "participants" | "settings" | "history";
type AddMode = "paste" | "excel" | "single";
type StatusFilter = "all" | "active" | "inactive";
type SortOrder = "default" | "az" | "za";

export default function SpinningWheelPage() {
  const wheelRef = useRef<SpinningWheelHandle | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const clockOffsetRef = useRef<number>(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSeqRef = useRef<number>(0);
  const celebratedSpinIdRef = useRef<string | null>(null);

  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<WheelLiveState>(() => createInitialWheelLiveState());
  const [templates, setTemplates] = useState<WheelTemplateSummary[]>([]);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [templateModalTab, setTemplateModalTab] = useState<"list" | "save" | "new">("list");
  const [templateBusy, setTemplateBusy] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"synced" | "saving" | "error">("synced");
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedStageLink, setCopiedStageLink] = useState(false);
  const [legacyLocalBackup, setLegacyLocalBackup] = useState<WheelPersistedState | null>(null);

  // Admin Panel Audio is independent from Stage Screen (default OFF to avoid double-echo on extended displays)
  const [adminSoundEnabled, setAdminSoundEnabled] = useState(false);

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

  // Spin & Winner Modal state (synced with server activeSpin)
  const [spinRequesting, setSpinRequesting] = useState(false);
  const [revealedSpinId, setRevealedSpinId] = useState<string | null>(null);
  const [resolvingWinner, setResolvingWinner] = useState(false);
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

  const getServerNow = useCallback(() => Date.now() + clockOffsetRef.current, []);

  const updateClockOffset = useCallback((serverTime?: number) => {
    if (typeof serverTime === "number" && Number.isFinite(serverTime)) {
      clockOffsetRef.current = serverTime - Date.now();
    }
  }, []);

  const applyServerLiveState = useCallback(
    (next: WheelLiveState, serverTime?: number) => {
      updateClockOffset(serverTime);
      setState(next);
      broadcastWheelStageState(
        next.stageKey,
        toWheelStagePublicState(next, serverTime ?? Date.now() + clockOffsetRef.current)
      );
      saveWheelState({
        eventTitle: next.eventTitle,
        participants: next.participants,
        history: next.history,
        settings: next.settings,
      });
    },
    [updateClockOffset]
  );

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/wheel/templates", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { templates: WheelTemplateSummary[] };
        if (Array.isArray(data.templates)) {
          setTemplates(data.templates);
        }
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  // Hydrate live state & templates from server on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [liveRes, tplRes] = await Promise.all([
          fetch("/api/admin/wheel/live", { cache: "no-store" }),
          fetch("/api/admin/wheel/templates", { cache: "no-store" }),
        ]);

        let loadedTemplates: WheelTemplateSummary[] = [];
        if (tplRes.ok) {
          const tplData = (await tplRes.json()) as { templates: WheelTemplateSummary[] };
          if (Array.isArray(tplData.templates)) loadedTemplates = tplData.templates;
        }

        if (liveRes.ok && !cancelled) {
          const data = (await liveRes.json()) as { state: WheelLiveState; serverTime: number };
          applyServerLiveState(data.state, data.serverTime);
          setTemplates(loadedTemplates);

          // Offer one-click migration if browser has legacy localStorage data while server is still fresh default
          try {
            const localLegacy = loadWheelState();
            const serverIsDefault =
              data.state.version === 1 &&
              loadedTemplates.length === 0 &&
              data.state.participants.every((p) => p.id.startsWith("part-default-"));
            const localHasCustom =
              localLegacy.participants.length > 0 &&
              !localLegacy.participants.every((p) => p.id.startsWith("part-default-"));
            if (serverIsDefault && localHasCustom) {
              setLegacyLocalBackup(localLegacy);
            }
          } catch {
            // Ignore
          }
        }
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [applyServerLiveState]);

  // Persist live changes (eventTitle, participants, settings, history) to server & broadcast to stage
  const persistLivePatch = useCallback(
    async (next: WheelLiveState) => {
      const seq = ++saveSeqRef.current;
      setSyncStatus("saving");
      try {
        const res = await fetch("/api/admin/wheel/live", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventTitle: next.eventTitle,
            participants: next.participants,
            settings: next.settings,
            history: next.history,
          }),
        });
        if (seq !== saveSeqRef.current) return; // Ignore stale out-of-order response
        if (res.ok) {
          const data = (await res.json()) as { state: WheelLiveState; serverTime: number };
          updateClockOffset(data.serverTime);
          broadcastWheelStageState(
            data.state.stageKey,
            toWheelStagePublicState(data.state, data.serverTime)
          );
          setSyncStatus("synced");
        } else {
          setSyncStatus("error");
        }
      } catch {
        if (seq === saveSeqRef.current) setSyncStatus("error");
      }
    },
    [updateClockOffset]
  );

  const mutateLive = useCallback(
    (
      updater: (prev: WheelLiveState) => WheelLiveState,
      options?: { debounceMs?: number; markUnsaved?: boolean }
    ) => {
      setState((prev) => {
        const next: WheelLiveState = {
          ...updater(prev),
          version: prev.version + 1,
          updatedAt: Date.now(),
        };
        broadcastWheelStageState(
          next.stageKey,
          toWheelStagePublicState(next, Date.now() + clockOffsetRef.current)
        );
        saveWheelState({
          eventTitle: next.eventTitle,
          participants: next.participants,
          history: next.history,
          settings: next.settings,
        });
        if (options?.markUnsaved !== false && next.activeTemplateId) {
          setHasUnsavedChanges(true);
        }
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        const delay = options?.debounceMs ?? 0;
        if (delay > 0) {
          saveTimerRef.current = setTimeout(() => {
            persistLivePatch(next);
          }, delay);
        } else {
          persistLivePatch(next);
        }
        return next;
      });
    },
    [persistLivePatch]
  );

  // Clear local winner reveal state when activeSpin is cleared
  useEffect(() => {
    if (!state.activeSpin) {
      setRevealedSpinId(null);
      celebratedSpinIdRef.current = null;
    }
  }, [state.activeSpin]);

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

  const activeSpin = state.activeSpin;
  const isSpinning = Boolean(
    spinRequesting || (activeSpin && revealedSpinId !== activeSpin.spinId)
  );
  const pendingWinnerParticipant =
    activeSpin && revealedSpinId === activeSpin.spinId ? activeSpin.winnerSnapshot : null;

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

  // Trigger authoritative server spin (synchronizes Admin + Stage Screen identically)
  const handleRequestSpin = useCallback(async () => {
    if (isSpinning || pendingWinnerParticipant || segments.length === 0 || !hydrated) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setActionError(null);
    if (adminSoundEnabled) {
      soundEngine.unlock().catch(() => {});
    }
    setSpinRequesting(true);
    try {
      const res = await fetch("/api/admin/wheel/spin", { method: "POST" });
      const data = (await res.json()) as {
        state?: WheelLiveState;
        serverTime?: number;
        error?: string;
      };
      if (res.ok && data.state) {
        setRevealedSpinId(null);
        applyServerLiveState(data.state, data.serverTime);
      } else {
        if (data.state) applyServerLiveState(data.state, data.serverTime);
        if (data.error) setActionError(data.error);
      }
    } catch {
      setActionError("Gagal menghubungi server saat memutar roda. Periksa koneksi Anda.");
    } finally {
      setSpinRequesting(false);
    }
  }, [
    isSpinning,
    pendingWinnerParticipant,
    segments.length,
    hydrated,
    adminSoundEnabled,
    applyServerLiveState,
  ]);

  const handleSyncedSpinComplete = useCallback(
    (spin: WheelActiveSpin) => {
      setRevealedSpinId(spin.spinId);
      if (celebratedSpinIdRef.current !== spin.spinId) {
        celebratedSpinIdRef.current = spin.spinId;
        if (adminSoundEnabled) {
          soundEngine.wheelWin();
        }
        fireCelebrationConfetti();
      }
    },
    [adminSoundEnabled, fireCelebrationConfetti]
  );

  // Keyboard shortcut: Space to spin (when idle and not typing)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (templateModalOpen || pendingWinnerParticipant || isSpinning || segments.length === 0) return;
      e.preventDefault();
      handleRequestSpin();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [templateModalOpen, pendingWinnerParticipant, isSpinning, segments.length, handleRequestSpin]);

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

  const getStageUrl = useCallback(() => {
    if (typeof window === "undefined") return `/stage/wheel?k=${encodeURIComponent(state.stageKey)}`;
    return `${window.location.origin}/stage/wheel?k=${encodeURIComponent(state.stageKey)}`;
  }, [state.stageKey]);

  const handleOpenStageScreen = () => {
    window.open(getStageUrl(), "bps_wheel_stage", "noopener,noreferrer");
  };

  const handleCopyStageLink = async () => {
    try {
      await navigator.clipboard.writeText(getStageUrl());
      setCopiedStageLink(true);
      setTimeout(() => setCopiedStageLink(false), 2200);
    } catch {
      // Ignore
    }
  };

  const handleRotateStageKey = async () => {
    if (
      !window.confirm(
        "Perbarui Link Layar Panggung? Layar panggung yang terbuka dengan link lama akan langsung terkunci."
      )
    ) {
      return;
    }
    const res = await fetch("/api/admin/wheel/stage-key", { method: "POST" });
    if (res.ok) {
      const data = (await res.json()) as { state: WheelLiveState; serverTime: number };
      applyServerLiveState(data.state, data.serverTime);
    }
  };

  const commitWinnerDecision = async (mode: "continue" | "remove", downloadProof = false) => {
    if (!pendingWinnerParticipant || !activeSpin || resolvingWinner) return;
    setResolvingWinner(true);
    try {
      const drawnAtIso = new Date().toISOString();
      const roundNumber = state.history.length + 1;

      if (downloadProof) {
        setCapturingProof(true);
        try {
          await downloadWinnerProofPng({
            participant: pendingWinnerParticipant,
            eventTitle: state.eventTitle,
            roundNumber,
            drawnAtIso,
          });
        } finally {
          setCapturingProof(false);
        }
      }

      const res = await fetch("/api/admin/wheel/resolve-winner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spinId: activeSpin.spinId, mode }),
      });

      if (res.ok) {
        const data = (await res.json()) as { state: WheelLiveState; serverTime: number };
        setConfirmRemoveModal(false);
        setRevealedSpinId(null);
        applyServerLiveState(data.state, data.serverTime);
      }
    } finally {
      setResolvingWinner(false);
    }
  };

  // Template Manager Handlers
  const handleSaveNewTemplate = async (input: {
    name: string;
    description: string;
    includeHistory: boolean;
  }) => {
    setTemplateBusy(true);
    try {
      const res = await fetch("/api/admin/wheel/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: input.name,
          description: input.description,
          eventTitle: state.eventTitle,
          participants: state.participants,
          settings: state.settings,
          history: state.history,
          includeHistory: input.includeHistory,
          linkToLive: true,
        }),
      });
      const data = (await res.json()) as {
        liveState?: WheelLiveState;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Gagal menyimpan template.");
      }
      if (data.liveState) {
        applyServerLiveState(data.liveState);
      }
      setHasUnsavedChanges(false);
      await fetchTemplates();
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleUpdateActiveTemplate = async (input: { includeHistory: boolean }) => {
    if (!state.activeTemplateId) return;
    setTemplateBusy(true);
    try {
      const res = await fetch(`/api/admin/wheel/templates/${encodeURIComponent(state.activeTemplateId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventTitle: state.eventTitle,
          participants: state.participants,
          settings: state.settings,
          history: input.includeHistory ? state.history : [],
        }),
      });
      const data = (await res.json()) as { liveState?: WheelLiveState; error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Gagal memperbarui template.");
      }
      if (data.liveState) {
        applyServerLiveState(data.liveState);
      }
      setHasUnsavedChanges(false);
      await fetchTemplates();
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleLoadTemplate = async (id: string, resetWinners: boolean) => {
    setTemplateBusy(true);
    try {
      const res = await fetch(`/api/admin/wheel/templates/${encodeURIComponent(id)}/load`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetWinners }),
      });
      if (res.ok) {
        const data = (await res.json()) as { state: WheelLiveState; serverTime: number };
        applyServerLiveState(data.state, data.serverTime);
        setHasUnsavedChanges(false);
      }
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleDuplicateTemplate = async (id: string) => {
    setTemplateBusy(true);
    try {
      const detailRes = await fetch(`/api/admin/wheel/templates/${encodeURIComponent(id)}`, {
        cache: "no-store",
      });
      if (!detailRes.ok) return;
      const { template } = (await detailRes.json()) as { template: WheelTemplate };
      await fetch("/api/admin/wheel/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${template.name} (Salinan)`,
          description: template.description,
          eventTitle: template.eventTitle,
          participants: template.participants,
          settings: template.settings,
          history: template.history,
          includeHistory: template.history.length > 0,
          linkToLive: false,
        }),
      });
      await fetchTemplates();
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleExportTemplateExcel = async (id: string) => {
    const res = await fetch(`/api/admin/wheel/templates/${encodeURIComponent(id)}`, {
      cache: "no-store",
    });
    if (!res.ok) return;
    const { template } = (await res.json()) as { template: WheelTemplate };
    exportParticipantsToXlsx(template.participants, template.name);
  };

  const handleDeleteTemplate = async (id: string, name: string) => {
    if (!window.confirm(`Hapus template "${name}" secara permanen?`)) return;
    setTemplateBusy(true);
    try {
      const res = await fetch(`/api/admin/wheel/templates/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        const data = (await res.json()) as { liveState?: WheelLiveState };
        if (data.liveState) {
          applyServerLiveState(data.liveState);
        }
        await fetchTemplates();
      }
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleCreateNewSession = async (input: { mode: "blank" | "sample"; eventTitle: string }) => {
    setTemplateBusy(true);
    try {
      const res = await fetch("/api/admin/wheel/new-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (res.ok) {
        const data = (await res.json()) as { state: WheelLiveState; serverTime: number };
        applyServerLiveState(data.state, data.serverTime);
        setHasUnsavedChanges(false);
      }
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleMigrateLegacyLocal = () => {
    if (!legacyLocalBackup) return;
    mutateLive((prev) => ({
      ...prev,
      eventTitle: legacyLocalBackup.eventTitle,
      participants: legacyLocalBackup.participants,
      history: legacyLocalBackup.history,
      settings: legacyLocalBackup.settings,
    }));
    setLegacyLocalBackup(null);
  };

  // Bulk Copy-Paste Handler
  const handleApplyBulkPaste = (replaceAll: boolean) => {
    setImportFeedback(null);
    const parsed = parseBulkParticipants(bulkText, replaceAll ? 0 : state.participants.length);
    if (parsed.length === 0) {
      setImportFeedback({ type: "err", text: "Tidak ada nama peserta valid yang terdeteksi." });
      return;
    }
    mutateLive((prev) => ({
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
        mutateLive((prev) => ({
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
    mutateLive((prev) => ({ ...prev, participants: [...prev.participants, created] }));
    setNewName("");
    setNewEmpId("");
    setNewDept("");
    setNewCompany("");
    setNewColor(LUX_WHEEL_COLORS[(state.participants.length + 1) % LUX_WHEEL_COLORS.length]);
  };

  const handleSortWheelOrder = (order: "az" | "za" | "shuffle") => {
    if (order === "az" || order === "za") {
      setSortOrder(order);
      mutateLive((prev) => ({
        ...prev,
        participants: [...prev.participants].sort((a, b) =>
          order === "az"
            ? a.name.localeCompare(b.name, "id", { sensitivity: "base" })
            : b.name.localeCompare(a.name, "id", { sensitivity: "base" })
        ),
      }));
    } else {
      setSortOrder("default");
      mutateLive((prev) => {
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
    mutateLive((prev) => ({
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
    mutateLive((prev) => ({
      ...prev,
      participants: prev.participants.filter((p) => p.id !== id),
    }));
  };

  const handleToggleParticipant = (id: string) => {
    mutateLive((prev) => ({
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
    mutateLive((prev) => ({
      ...prev,
      participants: prev.participants.map((p) => ({
        ...p,
        tickets: Math.max(1, p.initialTickets),
        enabled: true,
      })),
    }));
  };

  const handleClearAllParticipants = () => {
    if (!window.confirm("Hapus SELURUH daftar peserta sesi aktif saat ini? (Template tersimpan tidak akan terhapus)")) return;
    mutateLive((prev) => ({ ...prev, participants: [] }));
  };

  const handleResetDefaultParticipants = () => {
    if (!window.confirm("Muat ulang contoh daftar peserta bawaan?")) return;
    mutateLive((prev) => ({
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
    if (!window.confirm("Hapus seluruh riwayat pemenang sesi aktif?")) return;
    mutateLive((prev) => ({ ...prev, history: [] }));
  };

  return (
    <main className="font-java-enterprise min-h-screen flex flex-col bg-[#F6F6F4] text-[#111318]">
      {/* Sleek Modern Charcoal Top Bar */}
      <header className="sticky top-0 z-30 bg-[#111318]/95 backdrop-blur-md text-white border-b border-white/10">
        <div className="max-w-[1520px] mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {!presentationMode && (
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-neutral-200 transition-colors shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Portal</span>
              </Link>
            )}
            <BrandMark organization="BPS LUCKY WHEEL" size="sm" />
            <div className="hidden xl:flex items-center gap-2 pl-2.5 border-l border-white/12 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setTemplateModalTab("list");
                  setTemplateModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/8 hover:bg-white/14 text-xs font-medium text-neutral-200 transition cursor-pointer max-w-[220px]"
                title="Kelola Template Tersimpan"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#E5CB84] shrink-0" />
                <span className="truncate">
                  {state.activeTemplateName || "Sesi Tanpa Template"}
                </span>
                {hasUnsavedChanges && (
                  <span
                    className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                    title="Ada perubahan belum disimpan ke template"
                  />
                )}
              </button>
              <span
                className={`text-[10.5px] font-mono-num ${
                  syncStatus === "error"
                    ? "text-rose-400"
                    : syncStatus === "saving"
                      ? "text-amber-300"
                      : "text-emerald-400"
                }`}
              >
                {syncStatus === "saving"
                  ? "Menyimpan..."
                  : syncStatus === "error"
                    ? "Gagal Sync"
                    : "Tersimpan"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Template Manager Button */}
            <button
              type="button"
              onClick={() => {
                setTemplateModalTab("list");
                setTemplateModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-neutral-200 transition-colors cursor-pointer"
              title="Buka Daftar Template, Simpan Template, atau Buat Sesi Baru"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#E5CB84]" />
              <span className="hidden md:inline">Template ({templates.length})</span>
            </button>

            {/* Quick Save Template Button */}
            <button
              type="button"
              onClick={() => {
                setTemplateModalTab("save");
                setTemplateModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-neutral-200 transition-colors cursor-pointer"
              title="Simpan daftar peserta saat ini sebagai Template"
            >
              <Save className="w-3.5 h-3.5 text-emerald-300" />
              <span className="hidden lg:inline">Simpan</span>
            </button>

            {/* Open Stage Screen Button + Copy Link */}
            <div className="inline-flex items-center rounded-lg overflow-hidden border border-[#C8A24A]/60">
              <button
                type="button"
                onClick={handleOpenStageScreen}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#C8A24A] hover:bg-[#D9B55B] text-[#111318] text-xs font-bold transition-colors cursor-pointer"
                title="Buka Layar Panggung tersinkron di tab/jendela baru untuk proyektor/TV"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Layar Panggung</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </button>
              <button
                type="button"
                onClick={handleCopyStageLink}
                className="px-2 py-1.5 bg-[#1E242E] hover:bg-[#2A3240] text-neutral-200 text-xs transition-colors cursor-pointer"
                title="Salin Link Layar Panggung untuk dibuka di laptop/TV proyektor lain"
              >
                {copiedStageLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Link2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Admin Audio Toggle (independent from Stage Screen) */}
            <button
              type="button"
              onClick={() => setAdminSoundEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                adminSoundEnabled
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-white/8 text-neutral-400"
              }`}
              title="Audio Panel Admin (terpisah dari Layar Panggung agar tidak bergema)"
            >
              {adminSoundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span className="hidden xl:inline">
                {adminSoundEnabled ? "Audio Admin ON" : "Admin Mute"}
              </span>
            </button>

            {/* Hide/Show Config Panel (Single-screen Presentation Fallback) */}
            <button
              type="button"
              onClick={() => setPresentationMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                presentationMode
                  ? "bg-white text-[#111318] font-semibold"
                  : "bg-white/8 hover:bg-white/14 text-neutral-200"
              }`}
              title="Sembunyikan/Tampilkan panel samping"
            >
              {presentationMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>

            {/* Fullscreen API Button */}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-neutral-200 transition-colors cursor-pointer"
              title="Layar Penuh (Fullscreen)"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Optional One-Click Migration Banner for Legacy Browser Data */}
      {legacyLocalBackup && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5">
          <div className="max-w-[1520px] mx-auto flex items-center justify-between gap-3 flex-wrap text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Ditemukan <strong>{legacyLocalBackup.participants.length} peserta</strong> dari data
                browser lama (sebelum upgrade). Pindahkan ke server sekarang agar aman saat logout?
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleMigrateLegacyLocal}
                className="px-3 py-1 rounded-lg bg-[#111318] text-white font-semibold cursor-pointer"
              >
                Pindahkan ke Server
              </button>
              <button
                type="button"
                onClick={() => setLegacyLocalBackup(null)}
                className="px-2 py-1 text-amber-800 hover:underline cursor-pointer"
              >
                Abaikan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Modern Editorial Workspace */}
      <div
        className={`flex-1 w-full mx-auto px-4 sm:px-6 py-5 ${
          presentationMode ? "max-w-6xl flex flex-col items-center justify-center" : "max-w-[1520px]"
        }`}
      >
        <div
          className={`grid gap-6 items-start ${
            presentationMode ? "grid-cols-1 w-full" : "lg:grid-cols-12"
          }`}
        >
          {/* LEFT / CENTER: SCULPTURAL WHEEL STAGE */}
          <section
            className={`bg-white border border-[#E6E8EC] rounded-2xl shadow-[0_8px_32px_rgba(17,19,24,0.04)] px-6 py-6 flex flex-col items-center justify-center ${
              presentationMode ? "w-full py-8" : "lg:col-span-8"
            }`}
          >
            <div className="w-full flex flex-col items-center text-center mb-2">
              <h1
                className={`font-display font-bold tracking-tight text-[#111318] ${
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
              soundEnabled={adminSoundEnabled}
              showTicketsOnWheel={state.settings.showTicketsOnWheel}
              isSpinning={isSpinning}
              activeSpin={activeSpin}
              idleRotation={state.currentRotation}
              getServerNow={getServerNow}
              onSyncedSpinComplete={handleSyncedSpinComplete}
              onRequestSpin={handleRequestSpin}
              size={presentationMode ? 680 : 610}
            />

            {/* Primary Spin CTA */}
            <div className="mt-5 flex flex-col items-center w-full max-w-sm gap-2">
              <button
                type="button"
                disabled={isSpinning || Boolean(pendingWinnerParticipant) || segments.length === 0 || !hydrated}
                onClick={handleRequestSpin}
                className="w-full py-3.5 px-6 rounded-xl bg-[#111318] hover:bg-[#1F242D] disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-sm sm:text-base tracking-wide shadow-[0_10px_28px_rgba(17,19,24,0.18)] transition-all active:scale-[0.99] cursor-pointer"
              >
                {isSpinning
                  ? "Mengundi Pemenang (Tersinkron ke Panggung)..."
                  : segments.length === 0
                    ? "Tidak Ada Peserta Aktif"
                    : "Putar Undian Sekarang"}
              </button>
              <div className="text-[11px] text-[#64748B]">
                Putaran di panel ini otomatis tampil serentak di <strong>Layar Panggung</strong>
              </div>
              {actionError && (
                <div className="w-full px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs text-center">
                  {actionError}
                </div>
              )}
            </div>
          </section>

          {/* RIGHT: MODERN COMPACT SIDE PANEL */}
          {!presentationMode && (
            <aside className="lg:col-span-4 space-y-4">
              <div className="bg-white border border-[#E6E8EC] rounded-2xl shadow-[0_8px_32px_rgba(17,19,24,0.04)] p-4">
                {/* Modern Segmented Pill Tabs */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F2F3F5] mb-4">
                  <button
                    type="button"
                    onClick={() => setActiveTab("participants")}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer ${
                      activeTab === "participants"
                        ? "bg-white text-[#111318] shadow-xs"
                        : "text-[#64748B] hover:text-[#111318]"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Peserta ({state.participants.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("settings")}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer ${
                      activeTab === "settings"
                        ? "bg-white text-[#111318] shadow-xs"
                        : "text-[#64748B] hover:text-[#111318]"
                    }`}
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Aturan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("history")}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer ${
                      activeTab === "history"
                        ? "bg-white text-[#111318] shadow-xs"
                        : "text-[#64748B] hover:text-[#111318]"
                    }`}
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Riwayat ({state.history.length})</span>
                  </button>
                </div>

                <div>
                  {/* TAB 1: PARTICIPANTS */}
                  {activeTab === "participants" && (
                    <div className="space-y-3.5">
                      {/* Clean Minimal Stat Tiles */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-3 rounded-xl bg-[#F8F9FA] border border-[#ECEDF0]">
                          <div className="text-[10px] font-medium text-[#6B7280]">Total</div>
                          <div className="font-mono-num text-lg font-bold text-[#111318] mt-0.5">
                            {state.participants.length}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#F8F9FA] border border-[#ECEDF0]">
                          <div className="text-[10px] font-medium text-[#6B7280]">Aktif</div>
                          <div className="font-mono-num text-lg font-bold text-emerald-700 mt-0.5">
                            {eligibleParticipants.length}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-[#F8F9FA] border border-[#ECEDF0]">
                          <div className="text-[10px] font-medium text-[#6B7280]">Menang</div>
                          <div className="font-mono-num text-lg font-bold text-amber-700 mt-0.5">
                            {inactiveCount}
                          </div>
                        </div>
                      </div>

                      {/* Input Mode Box */}
                      <div className="p-3 rounded-xl bg-[#F8F9FA] border border-[#ECEDF0] space-y-2.5">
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
                          onChange={(e) =>
                            mutateLive((prev) => ({ ...prev, eventTitle: e.target.value }), {
                              debounceMs: 300,
                            })
                          }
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
                              mutateLive((prev) => ({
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
                              mutateLive((prev) => ({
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
                              mutateLive((prev) => ({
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
                              mutateLive((prev) => ({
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
                            mutateLive(
                              (prev) => ({
                                ...prev,
                                settings: { ...prev.settings, spinDurationSec: Number(e.target.value) },
                              }),
                              { debounceMs: 250 }
                            )
                          }
                          className="w-full accent-[#1D6FA5]"
                        />
                      </div>

                      {/* Dual-Screen Stage Security & Backup Box */}
                      <div className="p-3 rounded-xl bg-[#F8F9FA] border border-[#E2E8F0] space-y-2.5">
                        <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#475569]">
                          Keamanan Layar Panggung &amp; Backup
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              exportParticipantsToXlsx(state.participants, state.eventTitle)
                            }
                            disabled={state.participants.length === 0}
                            className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-white hover:bg-slate-50 border border-[#CBD5E1] disabled:opacity-40 text-[#1E2D45] text-xs font-semibold cursor-pointer"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                            <span>Backup Peserta</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleRotateStageKey}
                            className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg bg-white hover:bg-rose-50 border border-[#CBD5E1] text-rose-700 text-xs font-semibold cursor-pointer"
                            title="Cabut akses link panggung lama dan buat link baru"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Reset Link Stage</span>
                          </button>
                        </div>
                      </div>

                      <div className="p-3 rounded-sm bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                        Sesi aktif &amp; seluruh template tersimpan otomatis di{" "}
                        <strong>Server</strong> — aman meskipun Anda logout atau berganti perangkat.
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
        {pendingWinnerParticipant && (
          <motion.div
            key="winner-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/70 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 18 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={{ type: "spring", stiffness: 280, damping: 24 }}
              className="w-full max-w-lg bg-white border border-[#E6E8EC] rounded-2xl shadow-2xl overflow-hidden"
            >
              {/* Clean Modern Charcoal Header */}
              <div className="bg-[#111318] px-6 py-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#C8A24A] flex items-center justify-center">
                    <Trophy className="w-4 h-4 text-[#111318]" />
                  </div>
                  <div>
                    <div className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#E5CB84]">
                      Pemenang Terpilih
                    </div>
                    <div className="text-xs font-medium text-neutral-300">{state.eventTitle}</div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={resolvingWinner}
                  onClick={() => commitWinnerDecision("continue", false)}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
                  title="Tutup & Lanjut"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-7 text-center">
                <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#111318] leading-tight">
                  {pendingWinnerParticipant.name}
                </h2>
                <div className="w-16 h-[3px] bg-[#C8A24A] mx-auto mt-3.5 rounded-full" />

                {/* 3 Metadata Variables: ID, Bagian, PT */}
                {(pendingWinnerParticipant.employeeId ||
                  pendingWinnerParticipant.department ||
                  pendingWinnerParticipant.company) && (
                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-center">
                    <div className="px-3 py-3 rounded-xl bg-[#F8F9FA] border border-[#ECEDF0]">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                        ID
                      </div>
                      <div className="font-mono-num text-sm font-semibold text-[#111318] mt-1 truncate">
                        {pendingWinnerParticipant.employeeId || "-"}
                      </div>
                    </div>
                    <div className="px-3 py-3 rounded-xl bg-[#F8F9FA] border border-[#ECEDF0]">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                        Bagian
                      </div>
                      <div className="text-sm font-semibold text-[#111318] mt-1 leading-snug break-words">
                        {pendingWinnerParticipant.department || "-"}
                      </div>
                    </div>
                    <div className="px-3 py-3 rounded-xl bg-[#F8F9FA] border border-[#ECEDF0]">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                        PT
                      </div>
                      <div className="text-sm font-semibold text-emerald-700 mt-1 leading-snug break-words">
                        {pendingWinnerParticipant.company || "-"}
                      </div>
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="mt-7 grid sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={resolvingWinner}
                    onClick={() => commitWinnerDecision("continue", false)}
                    className="w-full py-3 px-4 rounded-xl bg-[#111318] hover:bg-[#1F242D] disabled:opacity-50 text-white text-xs font-semibold tracking-wide transition cursor-pointer"
                  >
                    Tutup &amp; Lanjut
                  </button>
                  <button
                    type="button"
                    disabled={resolvingWinner}
                    onClick={() => {
                      setAutoCaptureProof(true);
                      setConfirmRemoveModal(true);
                    }}
                    className="w-full py-3 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 text-rose-700 text-xs font-semibold tracking-wide inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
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
        {pendingWinnerParticipant && confirmRemoveModal && (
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
              className="w-full max-w-md bg-white border border-[#E6E8EC] rounded-2xl shadow-2xl p-6 space-y-5"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-rose-600" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-[#111318]">
                    Konfirmasi Hapus Peserta
                  </h3>
                  <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
                    Karyawan{" "}
                    <strong className="text-[#111318]">{pendingWinnerParticipant.name}</strong>
                    {pendingWinnerParticipant.employeeId
                      ? ` (${pendingWinnerParticipant.employeeId})`
                      : ""}{" "}
                    akan <strong>dihapus dari sesi aktif undian</strong> agar tidak terpilih
                    kembali. Data master di template tersimpan tetap aman, dan riwayat kemenangannya
                    tetap tercatat.
                  </p>
                </div>
              </div>

              {/* Proof Capture Download Toggle */}
              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F8F9FA] border border-[#E5E7EB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCaptureProof}
                  onChange={(e) => setAutoCaptureProof(e.target.checked)}
                  className="mt-0.5 accent-[#111318] w-4 h-4 shrink-0"
                />
                <div className="text-xs">
                  <div className="font-semibold text-[#111318] flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[#C8A24A]" />
                    <span>Unduh Bukti Capture Pemenang (.PNG)</span>
                  </div>
                  <div className="text-[11px] text-[#6B7280] mt-0.5">
                    Otomatis menyimpan sertifikat gambar bukti pemenang (Nama, ID, Bagian, PT &amp;
                    waktu undian) ke perangkat Anda.
                  </div>
                </div>
              </label>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={capturingProof || resolvingWinner}
                  onClick={() => setConfirmRemoveModal(false)}
                  className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-neutral-50 border border-[#E5E7EB] text-[#374151] text-xs font-semibold transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={capturingProof || resolvingWinner}
                  onClick={() => commitWinnerDecision("remove", autoCaptureProof)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#111318] hover:bg-[#1F242D] disabled:opacity-50 text-white text-xs font-semibold transition cursor-pointer"
                >
                  {capturingProof
                    ? "Mengunduh..."
                    : resolvingWinner
                      ? "Memproses..."
                      : autoCaptureProof
                        ? "Unduh Bukti & Hapus"
                        : "Ya, Hapus Peserta"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* TEMPLATE MANAGER & NEW SESSION MODAL */}
      <WheelTemplateModal
        key={`${templateModalOpen}-${templateModalTab}`}
        open={templateModalOpen}
        initialTab={templateModalTab}
        onClose={() => setTemplateModalOpen(false)}
        liveState={state}
        templates={templates}
        busy={templateBusy}
        onSaveNewTemplate={handleSaveNewTemplate}
        onUpdateActiveTemplate={handleUpdateActiveTemplate}
        onLoadTemplate={handleLoadTemplate}
        onDuplicateTemplate={handleDuplicateTemplate}
        onExportTemplateExcel={handleExportTemplateExcel}
        onDeleteTemplate={handleDeleteTemplate}
        onCreateNewSession={handleCreateNewSession}
      />
    </main>
  );
}
