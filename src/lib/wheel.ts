import * as XLSX from "xlsx";

export const TWO_PI = Math.PI * 2;
export const POINTER_ANGLE = Math.PI * 1.5; // 12 o'clock (top) in Canvas 2D coordinates

export const WHEEL_STORAGE_KEY = "bps_lucky_wheel_participants_v2";

export type WheelProbabilityMode = "weight" | "tickets";

export interface WheelParticipant {
  id: string;
  name: string;
  department: string;
  color: string;
  tickets: number; // Kesempatan / kupon menang (default 1)
  initialTickets: number;
  weight: number;
  enabled: boolean;
}

export interface WheelWinnerLog {
  id: string;
  roundNumber: number;
  participantId: string;
  participantName: string;
  department: string;
  color: string;
  prizeNote: string; // Hadiah yang dimenangkan (opsional)
  drawnAt: string; // ISO timestamp
}

export interface WheelSettings {
  autoRemoveWinner: boolean; // Otomatis nonaktifkan peserta saat kupon habis (0) agar tidak menang 2x
  probabilityMode: WheelProbabilityMode;
  spinDurationSec: number;
  soundEnabled: boolean;
  showTicketsOnWheel: boolean;
}

export interface WheelPersistedState {
  eventTitle: string;
  participants: WheelParticipant[];
  history: WheelWinnerLog[];
  settings: WheelSettings;
}

export interface WheelSegment {
  participant: WheelParticipant;
  effectiveWeight: number;
  probability: number; // 0..1
  startAngle: number; // 0..2π
  endAngle: number; // 0..2π
  sweepAngle: number;
}

export const LUX_WHEEL_COLORS = [
  "#C89D28", // Royal Gold
  "#1A3A6E", // Deep Executive Navy
  "#0F6B54", // Emerald Prestige
  "#8C233A", // Burgundy Velvet
  "#264D8C", // Sapphire Blue
  "#6B3FA0", // Royal Amethyst
  "#9E5A1E", // Burnished Bronze
  "#166078", // Deep Teal
  "#7A1F4B", // Imperial Plum
  "#2E5A36", // Forest Luxe
];

export const DEFAULT_WHEEL_SETTINGS: WheelSettings = {
  autoRemoveWinner: true,
  probabilityMode: "weight",
  spinDurationSec: 6.5,
  soundEnabled: true,
  showTicketsOnWheel: false,
};

export function createDefaultParticipants(): WheelParticipant[] {
  const sample = [
    { name: "Ahmad Sutiawan", department: "Departemen IT" },
    { name: "Budi Santoso", department: "Operasional" },
    { name: "Citra Lestari", department: "Finance & Accounting" },
    { name: "Dewi Anggraini", department: "Human Capital" },
    { name: "Eko Prasetyo", department: "Commercial & Sales" },
    { name: "Faisal Rahman", department: "Supply Chain" },
    { name: "Gita Permata", department: "Corporate Legal" },
    { name: "Hendra Wijaya", department: "Engineering" },
  ];

  return sample.map((s, idx) => ({
    id: `part-default-${idx + 1}`,
    name: s.name,
    department: s.department,
    color: LUX_WHEEL_COLORS[idx % LUX_WHEEL_COLORS.length],
    tickets: 1,
    initialTickets: 1,
    weight: 1,
    enabled: true,
  }));
}

export function createInitialWheelState(): WheelPersistedState {
  return {
    eventTitle: "Undian Doorprize Resmi BPS",
    participants: createDefaultParticipants(),
    history: [],
    settings: { ...DEFAULT_WHEEL_SETTINGS },
  };
}

export function normalizeAngle(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/**
 * Filter participants eligible to appear on the wheel.
 */
export function getEligibleParticipants(
  participants: WheelParticipant[],
  autoRemoveWinner: boolean
): WheelParticipant[] {
  return participants.filter((p) => {
    if (!p.enabled) return false;
    if (autoRemoveWinner && p.tickets <= 0) return false;
    return true;
  });
}

/**
 * Compute proportional angular segments (total exactly 2π).
 */
export function computeWheelSegments(
  participants: WheelParticipant[],
  mode: WheelProbabilityMode
): WheelSegment[] {
  if (participants.length === 0) return [];

  const weights = participants.map((p) => {
    if (mode === "tickets") {
      return Math.max(1, p.tickets);
    }
    return Math.max(0.1, Number(p.weight) || 1);
  });

  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  let cursor = 0;

  return participants.map((participant, idx) => {
    const effectiveWeight = weights[idx];
    const probability = effectiveWeight / totalWeight;
    const sweepAngle = idx === participants.length - 1 ? TWO_PI - cursor : probability * TWO_PI;
    const startAngle = cursor;
    const endAngle = startAngle + sweepAngle;
    cursor = endAngle;

    return {
      participant,
      effectiveWeight,
      probability,
      startAngle,
      endAngle,
      sweepAngle,
    };
  });
}

/**
 * Given a wheel rotation (radians, clockwise), return which segment is currently
 * directly underneath the 12 o'clock pointer.
 */
export function getSegmentAtRotation(
  segments: WheelSegment[],
  rotation: number
): { index: number; segment: WheelSegment } | null {
  if (segments.length === 0) return null;
  const localAngle = normalizeAngle(POINTER_ANGLE - rotation);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (localAngle >= s.startAngle && localAngle < s.endAngle) {
      return { index: i, segment: s };
    }
  }
  return { index: segments.length - 1, segment: segments[segments.length - 1] };
}

function secureRandom(): number {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  }
  return Math.random();
}

/**
 * Pick a winning participant strictly according to probability weight and compute
 * the exact target rotation angle (6–9 full clockwise spins) landing cleanly inside the slice.
 */
export function pickWeightedSpinTarget(
  segments: WheelSegment[],
  currentRotation: number,
  randomFn: () => number = secureRandom
): {
  winnerIndex: number;
  winnerSegment: WheelSegment;
  targetRotation: number;
} {
  if (segments.length === 0) {
    throw new Error("Tidak ada peserta aktif untuk diundi.");
  }

  const r = randomFn();
  let acc = 0;
  let winnerIndex = segments.length - 1;
  for (let i = 0; i < segments.length; i++) {
    acc += segments[i].probability;
    if (r < acc) {
      winnerIndex = i;
      break;
    }
  }

  const winnerSegment = segments[winnerIndex];
  const interiorRatio = 0.18 + randomFn() * 0.64;
  const targetLocalAngle = winnerSegment.startAngle + winnerSegment.sweepAngle * interiorRatio;

  const desiredMod = normalizeAngle(POINTER_ANGLE - targetLocalAngle);
  const currentMod = normalizeAngle(currentRotation);
  const deltaMod = normalizeAngle(desiredMod - currentMod);
  const fullSpins = 6 + Math.floor(randomFn() * 4);

  const targetRotation = currentRotation + fullSpins * TWO_PI + deltaMod;

  return {
    winnerIndex,
    winnerSegment,
    targetRotation,
  };
}

/**
 * Parse bulk copy-pasted text into WheelParticipant items.
 * Supports:
 * - One name per line: "Budi Santoso"
 * - Tab / Comma / Semicolon / Pipe separated: "Budi Santoso\tDepartemen IT" or "Budi Santoso, Operasional"
 * - Automatically strips leading numbering like "1. Budi Santoso" or "- Budi Santoso"
 */
export function parseBulkParticipants(
  rawText: string,
  colorOffset = 0
): WheelParticipant[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const result: WheelParticipant[] = [];
  const now = Date.now();

  lines.forEach((line, idx) => {
    // Strip optional leading list numbering ("1. ", "1) ", "- ", "• ")
    const cleaned = line.replace(/^(?:\d+[.)]\s*|[-•*]\s+)/, "").trim();
    if (!cleaned) return;

    // Split by tab first (Excel copy-paste), otherwise pipe/semicolon/comma
    let parts: string[];
    if (cleaned.includes("\t")) {
      parts = cleaned.split("\t").map((s) => s.trim());
    } else if (cleaned.includes("|")) {
      parts = cleaned.split("|").map((s) => s.trim());
    } else if (cleaned.includes(";")) {
      parts = cleaned.split(";").map((s) => s.trim());
    } else if (cleaned.includes(",")) {
      parts = cleaned.split(",").map((s) => s.trim());
    } else {
      parts = [cleaned];
    }

    const name = parts[0]?.trim();
    if (!name) return;

    // Skip obvious header line if pasted directly from Excel
    const lowerName = name.toLowerCase();
    if (
      idx === 0 &&
      (lowerName === "nama" ||
        lowerName === "nama peserta" ||
        lowerName === "name" ||
        lowerName === "peserta")
    ) {
      return;
    }

    const department = parts[1]?.trim() || "";
    const parsedTickets = parts[2] ? Math.max(1, Number(parts[2]) || 1) : 1;
    const parsedWeight = parts[3] ? Math.max(0.1, Number(parts[3]) || 1) : 1;

    result.push({
      id: `part-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      department,
      color: LUX_WHEEL_COLORS[(colorOffset + result.length) % LUX_WHEEL_COLORS.length],
      tickets: parsedTickets,
      initialTickets: parsedTickets,
      weight: parsedWeight,
      enabled: true,
    });
  });

  return result;
}

/**
 * Parse uploaded Excel (.xlsx / .xls) or CSV file into WheelParticipant items.
 * Automatically detects Name & Department/Unit/Divisi columns (or uses Col A & Col B).
 */
export function parseParticipantsFromExcelBuffer(
  buffer: ArrayBuffer,
  colorOffset = 0
): WheelParticipant[] {
  const workbook = XLSX.read(buffer, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];

  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  if (rows.length === 0) return [];

  // Detect header row
  const firstRow = (rows[0] || []).map((c) => String(c ?? "").trim().toLowerCase());
  const nameKeywords = ["nama", "name", "peserta", "participant", "karyawan", "pegawai"];
  const deptKeywords = ["department", "departemen", "divisi", "unit", "bagian", "instansi", "jabatan"];
  const ticketKeywords = ["kupon", "tiket", "ticket", "kesempatan", "stok"];
  const weightKeywords = ["bobot", "weight", "peluang"];

  let nameCol = firstRow.findIndex((h) => nameKeywords.some((k) => h.includes(k)));
  let deptCol = firstRow.findIndex((h) => deptKeywords.some((k) => h.includes(k)));
  const ticketCol = firstRow.findIndex((h) => ticketKeywords.some((k) => h.includes(k)));
  const weightCol = firstRow.findIndex((h) => weightKeywords.some((k) => h.includes(k)));

  const hasHeader = nameCol !== -1 || deptCol !== -1 || firstRow[0] === "no";
  if (nameCol === -1) {
    // If Col A looks like "No" / numbers, use Col B; otherwise Col A
    nameCol = firstRow[0] === "no" || firstRow[0] === "no." ? 1 : 0;
  }
  if (deptCol === -1 && nameCol + 1 < firstRow.length && !hasHeader) {
    deptCol = nameCol + 1;
  } else if (deptCol === -1 && hasHeader) {
    // Check if there's an adjacent text column after nameCol
    if (nameCol + 1 < firstRow.length && nameCol + 1 !== ticketCol && nameCol + 1 !== weightCol) {
      deptCol = nameCol + 1;
    }
  }

  const startRow = hasHeader ? 1 : 0;
  const now = Date.now();
  const result: WheelParticipant[] = [];

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const rawName = String(row[nameCol] ?? "").trim();
    if (!rawName) continue;

    const department = deptCol >= 0 ? String(row[deptCol] ?? "").trim() : "";
    const tickets = ticketCol >= 0 ? Math.max(1, Number(row[ticketCol]) || 1) : 1;
    const weight = weightCol >= 0 ? Math.max(0.1, Number(row[weightCol]) || 1) : 1;

    result.push({
      id: `part-xls-${now}-${r}-${Math.random().toString(36).slice(2, 6)}`,
      name: rawName,
      department,
      color: LUX_WHEEL_COLORS[(colorOffset + result.length) % LUX_WHEEL_COLORS.length],
      tickets,
      initialTickets: tickets,
      weight,
      enabled: true,
    });
  }

  return result;
}

export function downloadParticipantTemplateXlsx(): void {
  const sampleRows = [
    { "Nama Peserta": "Ahmad Sutiawan", Department: "Departemen IT", Kupon: 1, Bobot: 1 },
    { "Nama Peserta": "Budi Santoso", Department: "Operasional", Kupon: 1, Bobot: 1 },
    { "Nama Peserta": "Citra Lestari", Department: "Finance & Accounting", Kupon: 1, Bobot: 1 },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws["!cols"] = [{ wch: 26 }, { wch: 24 }, { wch: 10 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, ws, "Daftar Peserta");
  XLSX.writeFile(wb, "template-peserta-undian-bps.xlsx");
}

/**
 * Load persisted wheel state safely from localStorage.
 */
export function loadWheelState(): WheelPersistedState {
  if (typeof window === "undefined") return createInitialWheelState();
  try {
    const raw = window.localStorage.getItem(WHEEL_STORAGE_KEY);
    if (!raw) return createInitialWheelState();
    const parsed = JSON.parse(raw) as Partial<WheelPersistedState>;
    if (!Array.isArray(parsed.participants)) return createInitialWheelState();

    return {
      eventTitle:
        typeof parsed.eventTitle === "string" && parsed.eventTitle.trim()
          ? parsed.eventTitle
          : "Undian Doorprize Resmi BPS",
      participants: parsed.participants.map((p, idx) => ({
        id: String(p.id || `part-${idx}`),
        name: String(p.name || `Peserta ${idx + 1}`),
        department: String(p.department || ""),
        color: String(p.color || LUX_WHEEL_COLORS[idx % LUX_WHEEL_COLORS.length]),
        tickets: Math.max(0, Number(p.tickets) || 0),
        initialTickets: Math.max(1, Number(p.initialTickets) || Math.max(1, Number(p.tickets) || 1)),
        weight: Math.max(0.1, Number(p.weight) || 1),
        enabled: Boolean(p.enabled ?? true),
      })),
      history: Array.isArray(parsed.history) ? parsed.history : [],
      settings: {
        ...DEFAULT_WHEEL_SETTINGS,
        ...(parsed.settings ?? {}),
      },
    };
  } catch {
    return createInitialWheelState();
  }
}

export function saveWheelState(state: WheelPersistedState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WHEEL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

export function formatWinnerTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function buildWinnerHistoryText(history: WheelWinnerLog[], eventTitle: string): string {
  const header = `RIWAYAT PEMENANG — ${eventTitle.toUpperCase()}\n========================================`;
  const lines = history.map(
    (h) =>
      `#${h.roundNumber} | ${formatWinnerTimestamp(h.drawnAt)} | ${h.participantName}${
        h.department ? ` (${h.department})` : ""
      }${h.prizeNote ? ` — Hadiah: ${h.prizeNote}` : ""}`
  );
  return [header, ...lines].join("\n");
}

export function exportWheelHistoryToCsv(history: WheelWinnerLog[], eventTitle: string): void {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [
    ["Putaran", "Waktu Undian", "Nama Pemenang", "Department", "Hadiah / Catatan"].map(esc).join(","),
    ...history.map((h) =>
      [
        h.roundNumber,
        formatWinnerTimestamp(h.drawnAt),
        h.participantName,
        h.department || "-",
        h.prizeNote || "-",
      ]
        .map(esc)
        .join(",")
    ),
  ];
  const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `riwayat-pemenang-${eventTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportWheelHistoryToXlsx(history: WheelWinnerLog[], eventTitle: string): void {
  const sheetRows = history.map((h) => ({
    "No. Putaran": h.roundNumber,
    "Waktu Undian": formatWinnerTimestamp(h.drawnAt),
    "Nama Pemenang": h.participantName,
    Department: h.department || "-",
    "Hadiah / Catatan": h.prizeNote || "-",
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws["!cols"] = [{ wch: 12 }, { wch: 22 }, { wch: 26 }, { wch: 22 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, ws, "Riwayat Pemenang");
  XLSX.writeFile(
    wb,
    `riwayat-pemenang-${eventTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.xlsx`
  );
}
