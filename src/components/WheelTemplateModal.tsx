"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Copy,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  History,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  WheelLiveState,
  WheelTemplateSummary,
  formatWinnerTimestamp,
} from "@/lib/wheel";

type ModalTab = "list" | "save" | "new";

interface WheelTemplateModalProps {
  open: boolean;
  initialTab?: ModalTab;
  onClose: () => void;
  liveState: WheelLiveState;
  templates: WheelTemplateSummary[];
  busy: boolean;
  onSaveNewTemplate: (input: {
    name: string;
    description: string;
    includeHistory: boolean;
  }) => Promise<void>;
  onUpdateActiveTemplate: (input: { includeHistory: boolean }) => Promise<void>;
  onLoadTemplate: (id: string, resetWinners: boolean) => Promise<void>;
  onDuplicateTemplate: (id: string) => Promise<void>;
  onExportTemplateExcel: (id: string) => Promise<void>;
  onDeleteTemplate: (id: string, name: string) => Promise<void>;
  onCreateNewSession: (input: {
    mode: "blank" | "sample";
    eventTitle: string;
  }) => Promise<void>;
}

export function WheelTemplateModal({
  open,
  initialTab = "list",
  onClose,
  liveState,
  templates,
  busy,
  onSaveNewTemplate,
  onUpdateActiveTemplate,
  onLoadTemplate,
  onDuplicateTemplate,
  onExportTemplateExcel,
  onDeleteTemplate,
  onCreateNewSession,
}: WheelTemplateModalProps) {
  const [tab, setTab] = useState<ModalTab>(initialTab);
  const [search, setSearch] = useState("");
  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [includeHistory, setIncludeHistory] = useState(false);
  const [newSessionTitle, setNewSessionTitle] = useState("Undian Doorprize BPS");
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Sync initial tab whenever opened
  const handleTabChange = (next: ModalTab) => {
    setTab(next);
    setFeedback(null);
    if (next === "save" && !tplName) {
      setTplName(
        liveState.activeTemplateName
          ? `${liveState.activeTemplateName} (Salinan)`
          : liveState.eventTitle || "Template Peserta BPS"
      );
    }
  };

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.eventTitle.toLowerCase().includes(q) ||
        t.createdBy.toLowerCase().includes(q)
    );
  }, [templates, search]);

  const handleSaveNewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim()) {
      setFeedback({ type: "err", text: "Nama template wajib diisi." });
      return;
    }
    setFeedback(null);
    try {
      await onSaveNewTemplate({
        name: tplName.trim(),
        description: tplDesc.trim(),
        includeHistory,
      });
      setTplName("");
      setTplDesc("");
      setFeedback({ type: "ok", text: "Template baru berhasil disimpan ke server." });
      setTab("list");
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal menyimpan template.",
      });
    }
  };

  const handleUpdateCurrent = async () => {
    setFeedback(null);
    try {
      await onUpdateActiveTemplate({ includeHistory });
      setFeedback({
        type: "ok",
        text: `Template "${liveState.activeTemplateName}" berhasil diperbarui.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal memperbarui template.",
      });
    }
  };

  const handleNewSession = async (mode: "blank" | "sample") => {
    setFeedback(null);
    try {
      await onCreateNewSession({
        mode,
        eventTitle: newSessionTitle.trim() || "Undian Doorprize BPS",
      });
      onClose();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Gagal membuat sesi baru.",
      });
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="wheel-template-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/70 backdrop-blur-xs"
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0, y: 16 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="w-full max-w-2xl bg-white border border-[#E6E8EC] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
          >
            {/* Header */}
            <div className="bg-[#111318] px-6 py-4 flex items-center justify-between text-white shrink-0">
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[#E5CB84]">
                  Penyimpanan Server Persisten
                </div>
                <h2 className="font-display text-lg font-bold mt-0.5">
                  Template &amp; Sesi Undian
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="px-6 pt-4 pb-3 border-b border-[#ECEDF0] bg-[#F8F9FA] shrink-0">
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#EAECEF]">
                <button
                  type="button"
                  onClick={() => handleTabChange("list")}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    tab === "list"
                      ? "bg-white text-[#111318] shadow-xs"
                      : "text-[#64748B] hover:text-[#111318]"
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Template Lama ({templates.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTabChange("save")}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    tab === "save"
                      ? "bg-white text-[#111318] shadow-xs"
                      : "text-[#64748B] hover:text-[#111318]"
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTabChange("new")}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    tab === "new"
                      ? "bg-white text-[#111318] shadow-xs"
                      : "text-[#64748B] hover:text-[#111318]"
                  }`}
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Buat Sesi Baru</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              {feedback && (
                <div
                  className={`px-3.5 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2 ${
                    feedback.type === "ok"
                      ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                      : "bg-rose-50 border border-rose-200 text-rose-700"
                  }`}
                >
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* TAB 1: SAVED TEMPLATES */}
              {tab === "list" && (
                <div className="space-y-3.5">
                  <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200/80 text-[11.5px] text-emerald-900 flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <strong>Data Peserta Aman:</strong> Template disimpan di server (tidak hilang
                      saat logout). Menghapus pemenang saat undian berlangsung hanya mengubah{" "}
                      <em>sesi aktif</em> dan tidak merusak daftar karyawan di template.
                    </div>
                  </div>

                  {templates.length > 0 && (
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Cari nama template atau judul acara..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F8F9FA] border border-[#E2E8F0] focus:border-[#111318] outline-none text-xs"
                      />
                    </div>
                  )}

                  {filteredTemplates.length === 0 ? (
                    <div className="py-10 px-4 text-center border border-dashed border-[#CBD5E1] rounded-xl bg-[#F8FAFC] space-y-2">
                      <div className="text-sm font-semibold text-[#1E2D45]">
                        {templates.length === 0
                          ? "Belum ada template tersimpan"
                          : "Template tidak ditemukan"}
                      </div>
                      <p className="text-xs text-[#64748B] max-w-sm mx-auto">
                        {templates.length === 0
                          ? "Simpan daftar peserta saat ini sebagai template agar bisa langsung dipakai lagi di acara berikutnya."
                          : "Coba kata kunci pencarian lain."}
                      </p>
                      {templates.length === 0 && (
                        <button
                          type="button"
                          onClick={() => handleTabChange("save")}
                          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#111318] text-white text-xs font-semibold cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          Simpan Template Pertama
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredTemplates.map((tpl) => {
                        const isActive = tpl.id === liveState.activeTemplateId;
                        return (
                          <div
                            key={tpl.id}
                            className={`p-4 rounded-xl border transition ${
                              isActive
                                ? "bg-amber-50/40 border-[#C8A24A]"
                                : "bg-white border-[#E6E8EC] hover:border-[#CBD5E1]"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="font-display text-sm font-bold text-[#111318] truncate">
                                    {tpl.name}
                                  </h3>
                                  {isActive && (
                                    <span className="px-2 py-0.5 rounded-full bg-[#C8A24A]/20 text-[#8A691B] text-[10px] font-bold uppercase tracking-wider">
                                      Sedang Dipakai
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-[#475569] mt-0.5 truncate">
                                  Judul Acara: <strong>{tpl.eventTitle}</strong>
                                </div>
                                {tpl.description && (
                                  <p className="text-[11px] text-[#64748B] mt-1">
                                    {tpl.description}
                                  </p>
                                )}
                                <div className="flex items-center flex-wrap gap-3 mt-2 text-[11px] text-[#64748B] font-mono-num">
                                  <span className="inline-flex items-center gap-1 text-[#111318] font-semibold">
                                    <Users className="w-3 h-3 text-[#1D6FA5]" />
                                    {tpl.participantCount} Peserta
                                  </span>
                                  {tpl.historyCount > 0 && (
                                    <span className="inline-flex items-center gap-1">
                                      <History className="w-3 h-3 text-amber-600" />
                                      {tpl.historyCount} Riwayat
                                    </span>
                                  )}
                                  <span>
                                    Diubah {formatWinnerTimestamp(new Date(tpl.updatedAt).toISOString())}
                                  </span>
                                  <span>oleh {tpl.createdBy}</span>
                                </div>
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="mt-3 pt-3 border-t border-[#ECEDF0] flex items-center flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  await onLoadTemplate(tpl.id, true);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111318] hover:bg-[#1F242D] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                                title="Muat seluruh peserta dengan status aktif penuh & riwayat kosong untuk undian baru"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Pakai (Reset Pemenang)</span>
                              </button>

                              {tpl.historyCount > 0 && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    await onLoadTemplate(tpl.id, false);
                                    onClose();
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-[#CBD5E1] disabled:opacity-40 text-[#1E2D45] text-xs font-semibold cursor-pointer"
                                >
                                  <FolderOpen className="w-3.5 h-3.5" />
                                  <span>Lanjutkan Sesi</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onDuplicateTemplate(tpl.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F8F9FA] hover:bg-[#EAECEF] border border-[#E2E8F0] text-[#334155] text-xs font-medium cursor-pointer"
                                title="Duplikat template"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Duplikat</span>
                              </button>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onExportTemplateExcel(tpl.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-medium cursor-pointer"
                                title="Unduh backup peserta ke Excel"
                              >
                                <FileSpreadsheet className="w-3.5 h-3.5" />
                                <span>Excel</span>
                              </button>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onDeleteTemplate(tpl.id, tpl.name)}
                                className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-medium cursor-pointer"
                                title="Hapus template"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: SAVE TEMPLATE */}
              {tab === "save" && (
                <div className="space-y-4">
                  {/* Quick Update Active Template */}
                  {liveState.activeTemplateId && liveState.activeTemplateName && (
                    <div className="p-4 rounded-xl bg-amber-50/70 border border-[#C8A24A]/60 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#8A691B]">
                            Template Aktif Saat Ini
                          </div>
                          <div className="font-display text-base font-bold text-[#111318] mt-0.5">
                            {liveState.activeTemplateName}
                          </div>
                          <p className="text-xs text-[#475569] mt-1">
                            Timpa template ini dengan {liveState.participants.length} peserta &amp;
                            pengaturan sesi aktif sekarang.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleUpdateCurrent}
                          className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#C8A24A] hover:bg-[#B8923A] disabled:opacity-40 text-[#111318] text-xs font-bold cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Perbarui Template Ini</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Save As New Template Form */}
                  <form
                    onSubmit={handleSaveNewSubmit}
                    className="p-4 rounded-xl bg-[#F8F9FA] border border-[#E2E8F0] space-y-3.5"
                  >
                    <div>
                      <div className="text-xs font-bold text-[#111318]">
                        Simpan sebagai Template Baru
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        Menyimpan {liveState.participants.length} peserta saat ini ke template baru
                        tanpa mengubah template lama.
                      </p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                        Nama Template <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={tplName}
                        onChange={(e) => setTplName(e.target.value)}
                        placeholder="Contoh: Karyawan PT BPS 2026 - Full"
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#CBD5E1] focus:border-[#111318] outline-none text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                        Catatan / Deskripsi (Opsional)
                      </label>
                      <input
                        type="text"
                        value={tplDesc}
                        onChange={(e) => setTplDesc(e.target.value)}
                        placeholder="Contoh: Data karyawan aktif untuk acara Townhall & Family Gathering"
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#CBD5E1] focus:border-[#111318] outline-none text-xs"
                      />
                    </div>

                    <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#334155]">
                      <input
                        type="checkbox"
                        checked={includeHistory}
                        onChange={(e) => setIncludeHistory(e.target.checked)}
                        className="mt-0.5 accent-[#111318] w-4 h-4"
                      />
                      <span>
                        Ikut simpan riwayat pemenang saat ini ({liveState.history.length} pemenang)
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={busy || !tplName.trim()}
                      className="w-full py-2.5 px-4 rounded-xl bg-[#111318] hover:bg-[#1F242D] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{busy ? "Menyimpan..." : "Simpan sebagai Template Baru"}</span>
                    </button>
                  </form>
                </div>
              )}

              {/* TAB 3: CREATE NEW SESSION */}
              {tab === "new" && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
                    Membuat sesi baru hanya mengosongkan ruang undian aktif saat ini.{" "}
                    <strong>Seluruh template yang sudah Anda simpan tetap aman</strong> dan bisa
                    dipakai kembali kapan saja.
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Judul Acara Sesi Baru
                    </label>
                    <input
                      type="text"
                      value={newSessionTitle}
                      onChange={(e) => setNewSessionTitle(e.target.value)}
                      placeholder="Contoh: Doorprize HUT BPS 2026"
                      className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#CBD5E1] focus:border-[#111318] outline-none text-sm"
                    />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleNewSession("blank")}
                      className="p-4 rounded-xl bg-[#111318] hover:bg-[#1F242D] disabled:opacity-40 text-white text-left transition cursor-pointer"
                    >
                      <div className="font-display text-sm font-bold flex items-center gap-2">
                        <FilePlus2 className="w-4 h-4 text-[#E5CB84]" />
                        <span>Mulai Kosong (0 Peserta)</span>
                      </div>
                      <p className="text-[11px] text-neutral-300 mt-1.5 leading-relaxed">
                        Cocok jika Anda ingin langsung import Excel atau copy-paste daftar peserta
                        baru.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleNewSession("sample")}
                      className="p-4 rounded-xl bg-white hover:bg-slate-50 border border-[#CBD5E1] disabled:opacity-40 text-[#111318] text-left transition cursor-pointer"
                    >
                      <div className="font-display text-sm font-bold flex items-center gap-2">
                        <Users className="w-4 h-4 text-[#1D6FA5]" />
                        <span>Mulai dengan Contoh Data</span>
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-1.5 leading-relaxed">
                        Memuat 8 contoh peserta bawaan untuk uji coba cepat layar panggung.
                      </p>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
