"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  ImagePlus,
  Play,
  Plus,
  Shield,
  Trash2,
  Upload,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { DynamicLuxBackground } from "@/components/DynamicLuxBackground";
import { LuxButton, LuxCard } from "@/components/LuxPrimitives";
import { QUIZ_PRESETS } from "@/data/presets";
import {
  compressLogoFile,
  downloadQuestionTemplateXlsx,
  exportQuizPackageJson,
  importQuestionsFromSpreadsheet,
} from "@/lib/excel-io";
import type { Question, QuestionType, QuizPackage } from "@/types/quiz";

const DRAFT_STORAGE_KEY = "bps_quiz_studio_draft_v1";

function createBlankQuestion(index: number): Question {
  return {
    id: `q_${Date.now()}_${index}`,
    type: "MULTIPLE_CHOICE",
    prompt: "",
    options: [
      { id: "A", text: "" },
      { id: "B", text: "" },
      { id: "C", text: "" },
      { id: "D", text: "" },
    ],
    correctOptionIds: ["A"],
    timeLimitSec: 20,
    points: 1000,
    explanation: "",
  };
}

function StudioInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetParam = searchParams.get("preset");
  const editPinParam = searchParams.get("editPin");

  const [pkg, setPkg] = useState<QuizPackage>(() => structuredClone(QUIZ_PRESETS[0].pkg));
  const [whitelistText, setWhitelistText] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);

  // Load active room (?editPin=), preset (?preset=), or saved localStorage draft
  useEffect(() => {
    if (editPinParam && /^\d{6}$/.test(editPinParam)) {
      fetch(`/api/rooms/${encodeURIComponent(editPinParam)}/host`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data?.state || !Array.isArray(data.questions)) return;
          setPkg({
            version: "1.0",
            title: data.state.title || "Kuis BPS",
            subtitle: data.state.subtitle || "",
            organization: data.state.organization || "BPS QUIZ",
            logoDataUrl: data.state.logoDataUrl,
            questions: data.questions,
            settings: {
              mode: "SELF_PACED",
              theme: data.state.theme || "OBSIDIAN_GOLD",
              accessPolicy: data.state.accessPolicy || "OPEN",
              whitelist: [],
              requireUnit: Boolean(data.state.requireUnit),
              showScoreImmediately: Boolean(data.state.showScoreImmediately),
              shuffleQuestions: Boolean(data.state.shuffleQuestions),
              shuffleOptions: Boolean(data.state.shuffleOptions),
              sessionDurationMin: data.state.sessionDurationMin || 10,
              accessCode: data.accessCode || "",
              customPin: "",
            },
          });
          setStatusMsg(
            `Memuat ${data.questions.length} soal dari Room PIN ${editPinParam}. Silakan edit soal, durasi waktu, PIN, atau kode validator lalu luncurkan.`
          );
        })
        .catch(() => {});
      return;
    }
    if (presetParam) {
      const found = QUIZ_PRESETS.find((p) => p.id === presetParam);
      if (found) {
        setPkg(structuredClone(found.pkg));
        setWhitelistText(found.pkg.settings.whitelist.join("\n"));
        return;
      }
    }
    const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as QuizPackage;
        if (parsed?.questions?.length) {
          // Ensure saved drafts always use the seamless continuous auto-advance flow
          parsed.settings.mode = "SELF_PACED";
          parsed.settings.selfPacedTotalTimeSec = undefined;
          setPkg(parsed);
          setWhitelistText((parsed.settings.whitelist ?? []).join("\n"));
        }
      } catch {
        // Ignore corrupt draft
      }
    }
  }, [presetParam, editPinParam]);

  // Auto-save draft to localStorage (Zero-DB persistence for Host)
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(pkg));
      } catch {
        // Storage quota full
      }
    }, 500);
    return () => clearTimeout(t);
  }, [pkg]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const dataUrl = await compressLogoFile(file);
      setPkg((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      setStatusMsg("Logo berhasil dikompresi & diterapkan.");
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (file.name.endsWith(".json")) {
        const text = await file.text();
        const parsed = JSON.parse(text) as QuizPackage;
        if (!parsed.title || !Array.isArray(parsed.questions)) {
          throw new Error("Format JSON paket kuis tidak valid.");
        }
        setPkg(parsed);
        setWhitelistText((parsed.settings.whitelist ?? []).join("\n"));
        setStatusMsg(`Berhasil memuat paket JSON "${parsed.title}" (${parsed.questions.length} soal).`);
      } else {
        const imported = await importQuestionsFromSpreadsheet(file);
        setPkg((prev) => ({ ...prev, questions: imported }));
        setStatusMsg(`Berhasil mengimpor ${imported.length} soal dari ${file.name}.`);
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      e.target.value = "";
    }
  };

  const updateQuestion = (idx: number, patch: Partial<Question>) => {
    setPkg((prev) => {
      const next = [...prev.questions];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, questions: next };
    });
  };

  const changeQuestionType = (idx: number, newType: QuestionType) => {
    const q = pkg.questions[idx];
    if (newType === "TRUE_FALSE") {
      updateQuestion(idx, {
        type: newType,
        options: [
          { id: "A", text: "Benar" },
          { id: "B", text: "Salah" },
        ],
        correctOptionIds: ["A"],
      });
    } else if (newType === "SHORT_TEXT") {
      updateQuestion(idx, {
        type: newType,
        options: [],
        correctOptionIds: [],
        acceptedTexts: q.acceptedTexts?.length ? q.acceptedTexts : [""],
      });
    } else if (newType === "POLL") {
      updateQuestion(idx, {
        type: newType,
        options:
          q.options.length >= 2
            ? q.options
            : [
                { id: "A", text: "Opsi 1" },
                { id: "B", text: "Opsi 2" },
              ],
        correctOptionIds: [],
        points: 0,
      });
    } else {
      updateQuestion(idx, {
        type: newType,
        options:
          q.options.length >= 2
            ? q.options
            : [
                { id: "A", text: "" },
                { id: "B", text: "" },
                { id: "C", text: "" },
                { id: "D", text: "" },
              ],
        correctOptionIds: q.correctOptionIds.length ? q.correctOptionIds : ["A"],
        points: q.points === 0 ? 1000 : q.points,
      });
    }
  };

  const handleLaunchRoom = async () => {
    setErrorMsg(null);

    // Pre-flight business logic validation before calling API
    if (!pkg.title.trim() || pkg.title.trim().length < 2) {
      setErrorMsg("Judul Kuis wajib diisi (minimal 2 karakter).");
      return;
    }
    if (pkg.settings.customPin && !/^\d{6}$/.test(pkg.settings.customPin.trim())) {
      setErrorMsg("Custom PIN harus tepat 6 digit angka (atau kosongkan untuk auto-generate).");
      return;
    }
    for (let i = 0; i < pkg.questions.length; i++) {
      const q = pkg.questions[i];
      if (!q.prompt.trim() || q.prompt.trim().length < 3) {
        setErrorMsg(`Soal #${i + 1}: Teks pertanyaan wajib diisi.`);
        return;
      }
      if (q.type === "SHORT_TEXT") {
        const validTexts = (q.acceptedTexts ?? []).map((t) => t.trim()).filter(Boolean);
        if (validTexts.length === 0) {
          setErrorMsg(`Soal #${i + 1}: Isian Singkat wajib memiliki minimal 1 kunci jawaban.`);
          return;
        }
      } else {
        const filledOpts = q.options.filter((o) => o.text.trim().length > 0);
        if (filledOpts.length < 2) {
          setErrorMsg(`Soal #${i + 1}: Minimal 2 opsi jawaban harus terisi.`);
          return;
        }
        if (q.type !== "POLL") {
          const filledIds = new Set(filledOpts.map((o) => o.id));
          const hasValidKey = q.correctOptionIds.some((id) => filledIds.has(id));
          if (!hasValidKey) {
            setErrorMsg(`Soal #${i + 1}: Pilih minimal 1 jawaban benar pada opsi yang sudah terisi.`);
            return;
          }
        }
      }
    }

    setLaunching(true);
    try {
      const whitelist = whitelistText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const finalPackage: QuizPackage = {
        ...pkg,
        questions: pkg.questions.map((q) => ({
          ...q,
          options: q.type === "SHORT_TEXT" ? [] : q.options.filter((o) => o.text.trim().length > 0),
          acceptedTexts:
            q.type === "SHORT_TEXT" ? (q.acceptedTexts ?? []).map((t) => t.trim()).filter(Boolean) : undefined,
        })),
        settings: {
          ...pkg.settings,
          mode: "SELF_PACED",
          selfPacedTotalTimeSec: undefined,
          customPin: pkg.settings.customPin?.trim() || undefined,
          whitelist,
        },
      };

      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quiz: finalPackage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Validasi gagal. Pastikan semua soal dan opsi terisi lengkap.");
        setLaunching(false);
        return;
      }
      localStorage.setItem(`bps_quiz_host_${data.pin}`, data.hostToken);
      router.push(`/host/${data.pin}`);
    } catch {
      setErrorMsg("Gagal terhubung ke server.");
      setLaunching(false);
    }
  };

  return (
    <main className="min-h-screen relative pb-20">
      <DynamicLuxBackground theme="OBSIDIAN_GOLD" />
      {/* Sticky Studio Bar */}
      <header className="sticky top-0 z-30 lux-glass">
        <div className="max-w-6xl mx-auto px-5 h-18 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/admin/quiz"
              className="p-2 rounded-md border border-[var(--border-subtle)] hover:border-[#D4AF37] transition"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <BrandMark logoDataUrl={pkg.logoDataUrl} organization={pkg.organization || "BPS QUIZ"} size="sm" />
          </div>

          <div className="flex items-center gap-2.5">
            <LuxButton
              type="button"
              variant="outline"
              onClick={() => exportQuizPackageJson(pkg)}
              className="hidden sm:inline-flex px-3.5 py-2 text-xs"
            >
              <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Simpan .JSON</span>
            </LuxButton>
            <LuxButton
              type="button"
              disabled={launching}
              onClick={handleLaunchRoom}
              className="px-5 py-2.5 text-xs uppercase tracking-[0.14em]"
            >
              <Play className="w-4 h-4" />
              <span>{launching ? "Membuat Room..." : "Luncurkan Sesi"}</span>
            </LuxButton>
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-5 pt-8 space-y-8">
        {statusMsg && (
          <div className="px-4 py-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
            {errorMsg}
          </div>
        )}

        {/* Section 1: Event Identity, Theme & Import/Export */}
        <section className="grid lg:grid-cols-12 gap-6">
          <LuxCard variant="gold" corners className="lg:col-span-7 p-6 space-y-4">
            <h2 className="font-display font-bold text-lg">Identitas & Branding Acara</h2>

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Judul Kuis *
                </label>
                <input
                  type="text"
                  value={pkg.title}
                  onChange={(e) => setPkg((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-[var(--border-hairline)] focus:border-[#D4AF37] focus:outline-none text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                  Nama Instansi / Brand *
                </label>
                <input
                  type="text"
                  value={pkg.organization}
                  onChange={(e) => setPkg((p) => ({ ...p, organization: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-[var(--border-hairline)] focus:border-[#D4AF37] focus:outline-none text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Subjudul / Tagline Acara
              </label>
              <input
                type="text"
                value={pkg.subtitle || ""}
                onChange={(e) => setPkg((p) => ({ ...p, subtitle: e.target.value }))}
                placeholder="Contoh: Rapat Koordinasi Nasional 2026"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#090B10] border border-[var(--border-hairline)] focus:border-[#D4AF37] focus:outline-none text-sm"
              />
            </div>

            {/* Logo Uploader */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border-hairline)]">
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer transition">
                  <ImagePlus className="w-4 h-4 text-[#D4AF37]" />
                  <span>Upload Logo (PNG/SVG)</span>
                  <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                </label>
                {pkg.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => setPkg((p) => ({ ...p, logoDataUrl: undefined }))}
                    className="text-xs text-rose-400 hover:underline cursor-pointer"
                  >
                    Hapus Logo
                  </button>
                )}
              </div>
              <span className="text-[11px] text-[var(--text-secondary)]">
                Auto-kompresi &lt; 150 KB (tanpa database)
              </span>
            </div>
          </LuxCard>

          {/* Right: Mode, Security & Import/Export */}
          <LuxCard className="lg:col-span-5 p-6 space-y-4">
            <h2 className="font-display font-bold text-lg">Konfigurasi & Keamanan</h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#D4AF37] mb-1.5">
                  Durasi Sesi Kuis (Menit)
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={pkg.settings.sessionDurationMin ?? 10}
                  onChange={(e) =>
                    setPkg((p) => ({
                      ...p,
                      settings: {
                        ...p.settings,
                        sessionDurationMin: Math.max(1, Math.min(120, Number(e.target.value) || 10)),
                      },
                    }))
                  }
                  className="w-full lux-input px-3 py-2.5 text-xs font-mono-num font-bold"
                />
                <p className="text-[10px] text-[var(--text-secondary)] mt-1">
                  Timer global semua peserta. Saat habis → Alert Waktu Habis + Countdown 10 dtk → Podium Juara.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">Tema Visual</label>
                <select
                  value={pkg.settings.theme}
                  onChange={(e) =>
                    setPkg((p) => ({
                      ...p,
                      settings: { ...p.settings, theme: e.target.value as "OBSIDIAN_GOLD" | "EXECUTIVE_IVORY" },
                    }))
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-[#090B10] border border-[var(--border-hairline)] text-xs font-semibold"
                >
                  <option value="OBSIDIAN_GOLD">Obsidian Gold (Dark Lux)</option>
                  <option value="EXECUTIVE_IVORY">Executive Ivory (Light)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">Akses Peserta</label>
                <select
                  value={pkg.settings.accessPolicy}
                  onChange={(e) =>
                    setPkg((p) => ({
                      ...p,
                      settings: { ...p.settings, accessPolicy: e.target.value as "OPEN" | "WHITELIST" },
                    }))
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-[#090B10] border border-[var(--border-hairline)] text-xs font-semibold"
                >
                  <option value="OPEN">Open Join (PIN + Nama)</option>
                  <option value="WHITELIST">Whitelist NIP / Email</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#D4AF37] mb-1.5">
                  Kode Validator Sesi (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={pkg.settings.accessCode || ""}
                  onChange={(e) =>
                    setPkg((p) => ({
                      ...p,
                      settings: { ...p.settings, accessCode: e.target.value.toUpperCase() },
                    }))
                  }
                  placeholder="Kosong = Auto (BPS-XXXXXX)"
                  className="w-full lux-input px-3 py-2.5 text-xs font-mono-num uppercase"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Custom PIN 6 Digit (Opsional)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pkg.settings.customPin || ""}
                onChange={(e) =>
                  setPkg((p) => ({
                    ...p,
                    settings: {
                      ...p.settings,
                      customPin: e.target.value.replace(/\D/g, "").slice(0, 6),
                    },
                  }))
                }
                placeholder="Kosongkan untuk auto-generate 6 digit acak"
                className="w-full lux-input px-3 py-2 text-xs font-mono-num tracking-[0.22em]"
              />
            </div>

            <div className="flex flex-wrap gap-4 text-xs pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pkg.settings.requireUnit}
                  onChange={(e) =>
                    setPkg((p) => ({ ...p, settings: { ...p.settings, requireUnit: e.target.checked } }))
                  }
                  className="accent-[#D4AF37]"
                />
                <span>Wajib Department</span>
              </label>
              {pkg.settings.mode === "SELF_PACED" && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pkg.settings.showScoreImmediately}
                    onChange={(e) =>
                      setPkg((p) => ({
                        ...p,
                        settings: { ...p.settings, showScoreImmediately: e.target.checked },
                      }))
                    }
                    className="accent-[#D4AF37]"
                  />
                  <span>Tampilkan Skor Langsung</span>
                </label>
              )}
            </div>

            {pkg.settings.accessPolicy === "WHITELIST" && (
              <div className="pt-2 border-t border-[var(--border-hairline)]">
                <label className="block text-xs font-semibold text-[#D4AF37] mb-1.5 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  <span>Daftar Whitelist NIP / Email (1 per baris atau pisah koma)</span>
                </label>
                <textarea
                  rows={3}
                  value={whitelistText}
                  onChange={(e) => setWhitelistText(e.target.value)}
                  placeholder={"199001012015031001\nbudi@bps.go.id"}
                  className="w-full px-3 py-2 rounded-xl bg-[#090B10] border border-[var(--border-hairline)] text-xs font-mono-num"
                />
              </div>
            )}

            {/* Import / Template Bar */}
            <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer transition">
                <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Import Excel / CSV / JSON</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,.json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={downloadQuestionTemplateXlsx}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-hairline)] hover:border-[#D4AF37] text-xs font-semibold transition cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                <span>Template .XLSX</span>
              </button>
            </div>
          </LuxCard>
        </section>

        {/* Section 2: Question List Editor */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-xl">
              Daftar Pertanyaan ({pkg.questions.length})
            </h2>
            <button
              type="button"
              onClick={() =>
                setPkg((p) => ({ ...p, questions: [...p.questions, createBlankQuestion(p.questions.length + 1)] }))
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D4AF37]/15 text-[#E8C872] border border-[#D4AF37]/30 hover:bg-[#D4AF37]/25 text-xs font-bold transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Soal</span>
            </button>
          </div>

          <div className="space-y-4">
            {pkg.questions.map((q, qIdx) => (
              <LuxCard key={q.id} className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37] font-mono-num font-bold text-sm flex items-center justify-center">
                      {qIdx + 1}
                    </span>
                    <select
                      value={q.type}
                      onChange={(e) => changeQuestionType(qIdx, e.target.value as QuestionType)}
                      className="px-3 py-1.5 rounded-xl bg-[#090B10] border border-[var(--border-hairline)] text-xs font-semibold"
                    >
                      <option value="MULTIPLE_CHOICE">Pilihan Ganda (Tunggal)</option>
                      <option value="MULTI_SELECT">Pilihan Ganda Kompleks</option>
                      <option value="TRUE_FALSE">Benar / Salah</option>
                      <option value="SHORT_TEXT">Isian Singkat</option>
                      <option value="POLL">Polling (Tanpa Skor)</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <span>Poin</span>
                      <select
                        value={q.points}
                        disabled={q.type === "POLL"}
                        onChange={(e) => updateQuestion(qIdx, { points: Number(e.target.value) })}
                        className="px-2 py-1 rounded-lg bg-[#090B10] border border-[var(--border-hairline)] font-mono-num"
                      >
                        <option value={0}>0</option>
                        <option value={1000}>1000</option>
                        <option value={1500}>1500</option>
                        <option value={2000}>2000</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      title="Duplikat soal"
                      onClick={() =>
                        setPkg((p) => {
                          const clone = structuredClone(q);
                          clone.id = `q_${Date.now()}_dup`;
                          const next = [...p.questions];
                          next.splice(qIdx + 1, 0, clone);
                          return { ...p, questions: next };
                        })
                      }
                      className="p-2 rounded-lg border border-[var(--border-hairline)] hover:border-[#D4AF37] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {pkg.questions.length > 1 && (
                      <button
                        type="button"
                        title="Hapus soal"
                        onClick={() =>
                          setPkg((p) => ({ ...p, questions: p.questions.filter((_, i) => i !== qIdx) }))
                        }
                        className="p-2 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Question Prompt */}
                <textarea
                  rows={2}
                  value={q.prompt}
                  onChange={(e) => updateQuestion(qIdx, { prompt: e.target.value })}
                  placeholder="Tulis pertanyaan teks di sini..."
                  className="w-full px-4 py-3 rounded-2xl bg-[#090B10] border border-[var(--border-hairline)] focus:border-[#D4AF37] focus:outline-none text-sm"
                />

                {/* Options or Short Text */}
                {q.type === "SHORT_TEXT" ? (
                  <div>
                    <label className="block text-xs font-semibold text-emerald-400 mb-1.5">
                      Jawaban Benar yang Diterima (pisahkan dengan tanda | untuk sinonim)
                    </label>
                    <input
                      type="text"
                      value={(q.acceptedTexts ?? []).join(" | ")}
                      onChange={(e) =>
                        updateQuestion(qIdx, {
                          acceptedTexts: e.target.value.split("|").map((s) => s.trim()),
                        })
                      }
                      placeholder="Contoh: PDB | GDP | Produk Domestik Bruto"
                      className="w-full px-4 py-2.5 rounded-xl bg-[#090B10] border border-emerald-500/30 text-sm"
                    />
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {q.options.map((opt, oIdx) => {
                      const isCorrect = q.correctOptionIds.includes(opt.id);
                      return (
                        <div
                          key={opt.id}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                            isCorrect && q.type !== "POLL"
                              ? "border-emerald-500/50 bg-emerald-500/10"
                              : "border-[var(--border-hairline)] bg-[#090B10]"
                          }`}
                        >
                          {q.type !== "POLL" && (
                            <button
                              type="button"
                              title="Tandai sebagai jawaban benar"
                              onClick={() => {
                                if (q.type === "MULTI_SELECT") {
                                  const next = isCorrect
                                    ? q.correctOptionIds.filter((id) => id !== opt.id)
                                    : [...q.correctOptionIds, opt.id];
                                  updateQuestion(qIdx, { correctOptionIds: next });
                                } else {
                                  updateQuestion(qIdx, { correctOptionIds: [opt.id] });
                                }
                              }}
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition cursor-pointer ${
                                isCorrect
                                  ? "bg-emerald-500 text-[#090B10]"
                                  : "bg-white/10 text-[var(--text-secondary)] hover:bg-white/20"
                              }`}
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          )}
                          <span className="font-mono-num text-xs font-bold text-[#D4AF37] w-4">{opt.id}</span>
                          <input
                            type="text"
                            value={opt.text}
                            onChange={(e) => {
                              const nextOpts = [...q.options];
                              nextOpts[oIdx] = { ...opt, text: e.target.value };
                              updateQuestion(qIdx, { options: nextOpts });
                            }}
                            placeholder={`Teks opsi ${opt.id}...`}
                            className="flex-1 bg-transparent text-sm focus:outline-none"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Optional Explanation */}
                <input
                  type="text"
                  value={q.explanation || ""}
                  onChange={(e) => updateQuestion(qIdx, { explanation: e.target.value })}
                  placeholder="Penjelasan / pembahasan singkat (opsional, tampil saat fase Reveal)"
                  className="w-full lux-input px-4 py-2 text-xs text-[var(--text-secondary)] focus:text-white"
                />
              </LuxCard>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="min-h-screen lux-backdrop" />}>
      <StudioInner />
    </Suspense>
  );
}
