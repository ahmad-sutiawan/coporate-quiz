import * as XLSX from "xlsx";

export const TWO_PI = Math.PI * 2;
export const POINTER_ANGLE = Math.PI * 1.5; // 12 o'clock (top) in Canvas 2D coordinates

export const WHEEL_STORAGE_KEY = "bps_lucky_wheel_participants_v2";

export type WheelProbabilityMode = "weight" | "tickets";

export interface WheelParticipant {
  id: string;
  name: string; // Nama
  employeeId: string; // ID (e.g. EMP-106)
  department: string; // Bagian / Department
  company: string; // PT / Perusahaan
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
  employeeId: string;
  department: string;
  company: string;
  color: string;
  drawnAt: string; // ISO timestamp
}

export interface WheelSettings {
  autoRemoveWinner: boolean;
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
  spinDurationSec: 14,
  soundEnabled: true,
  showTicketsOnWheel: false,
};

/**
 * Detects whether a string looks like an Employee ID / NIP / NIK / Code
 * (e.g. "EMP-106", "BPS001", "19870512", "K-042") rather than a human name.
 */
export function looksLikeParticipantId(value: string): boolean {
  const s = value.trim();
  if (!s || /\s/.test(s)) return false;
  return /^(?:\d{2,}|[A-Za-z]{1,6}[-_/]?\d{1,12}(?:[-_/][A-Za-z0-9]+)?)$/.test(s);
}

export function createDefaultParticipants(): WheelParticipant[] {
  const sample = [
    { name: "Ahmad Sutiawan", employeeId: "EMP-101", department: "Departemen IT", company: "PT Baja Perkasa Sentosa" },
    { name: "Budi Santoso", employeeId: "EMP-102", department: "Operasional", company: "PT Baja Perkasa Sentosa" },
    { name: "Citra Lestari", employeeId: "EMP-103", department: "Finance & Accounting", company: "PT Baja Perkasa Sentosa" },
    { name: "Dewi Anggraini", employeeId: "EMP-104", department: "Human Capital", company: "PT Baja Perkasa Sentosa" },
    { name: "Eko Prasetyo", employeeId: "EMP-105", department: "Commercial & Sales", company: "PT Baja Perkasa Sentosa" },
    { name: "Yudi Latif", employeeId: "EMP-106", department: "Supply Chain", company: "PT Baja Perkasa Sentosa" },
    { name: "Gita Permata", employeeId: "EMP-107", department: "Corporate Legal", company: "PT Baja Perkasa Sentosa" },
    { name: "Hendra Wijaya", employeeId: "EMP-108", department: "Engineering", company: "PT Baja Perkasa Sentosa" },
  ];

  return sample.map((s, idx) => ({
    id: `part-default-${idx + 1}`,
    name: s.name,
    employeeId: s.employeeId,
    department: s.department,
    company: s.company,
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
  // 4x more spins (32..51 full rotations) with random variation every spin so rhythm is never constant
  const fullSpins = 32 + Math.floor(randomFn() * 20);

  const targetRotation = currentRotation + fullSpins * TWO_PI + deltaMod;

  return {
    winnerIndex,
    winnerSegment,
    targetRotation,
  };
}

/**
 * Parse bulk copy-pasted text into WheelParticipant items with 4 fields:
 * Nama, ID, Bagian (Department), PT (Company).
 * Smartly handles both:
 * - "Nama, ID, Bagian, PT" (or tab-separated from Excel)
 * - "ID, Nama, Bagian, PT" (auto-swaps when col 0 looks like EMP-106)
 * - "Nama, Bagian, PT" or plain "Nama"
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
    const cleaned = line.replace(/^(?:\d+[.)]\s*|[-•*]\s+)/, "").trim();
    if (!cleaned) return;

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

    // Skip header line if pasted directly from Excel
    const lowerFirst = (parts[0] || "").toLowerCase();
    const lowerSecond = (parts[1] || "").toLowerCase();
    if (
      idx === 0 &&
      (["nama", "nama peserta", "name", "peserta", "id", "nip", "nik", "emp", "no", "no.", "kode"].includes(
        lowerFirst
      ) ||
        ["nama", "nama peserta", "name", "peserta", "id", "bagian", "department", "pt"].includes(
          lowerSecond
        ))
    ) {
      return;
    }

    let name = "";
    let employeeId = "";
    let department = "";
    let company = "";

    if (parts.length === 1) {
      name = parts[0];
    } else if (looksLikeParticipantId(parts[0]) && !looksLikeParticipantId(parts[1])) {
      // Format: ID | Nama | Bagian | PT
      employeeId = parts[0];
      name = parts[1];
      department = parts[2] || "";
      company = parts[3] || "";
    } else if (looksLikeParticipantId(parts[1]) && !looksLikeParticipantId(parts[0])) {
      // Format: Nama | ID | Bagian | PT
      name = parts[0];
      employeeId = parts[1];
      department = parts[2] || "";
      company = parts[3] || "";
    } else if (parts.length >= 4) {
      // Explicit 4 columns default: Nama | ID | Bagian | PT
      name = parts[0];
      employeeId = parts[1];
      department = parts[2];
      company = parts[3];
    } else {
      // Format: Nama | Bagian | PT
      name = parts[0];
      department = parts[1] || "";
      company = parts[2] || "";
    }

    if (!name.trim()) return;

    result.push({
      id: `part-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim(),
      employeeId: employeeId.trim(),
      department: department.trim(),
      company: company.trim(),
      color: LUX_WHEEL_COLORS[(colorOffset + result.length) % LUX_WHEEL_COLORS.length],
      tickets: 1,
      initialTickets: 1,
      weight: 1,
      enabled: true,
    });
  });

  return result;
}

/**
 * Parse uploaded Excel (.xlsx / .xls) or CSV file into WheelParticipant items.
 * Detects 4 core columns in any order: Nama, ID, Bagian/Department, PT/Perusahaan.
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

  const firstRowRaw = (rows[0] || []).map((c) => String(c ?? "").trim());
  const firstRow = firstRowRaw.map((c) => c.toLowerCase());
  const isHeaderCandidate = (val: string) => Boolean(val) && !/\d/.test(val);

  const nameKeywords = ["nama", "name", "peserta", "participant", "karyawan", "pegawai"];
  const idKeywords = ["id", "nip", "nik", "emp", "kode", "code", "badge", "induk"];
  const deptKeywords = ["bagian", "department", "departemen", "divisi", "unit", "jabatan", "section"];
  const companyKeywords = ["pt", "perusahaan", "company", "entitas", "instansi", "corp", "cabang"];
  const ticketKeywords = ["kupon", "tiket", "ticket", "kesempatan", "stok"];
  const weightKeywords = ["bobot", "weight", "peluang"];

  let nameCol = firstRow.findIndex(
    (h) => isHeaderCandidate(h) && nameKeywords.some((k) => h.includes(k))
  );
  let idCol = firstRow.findIndex(
    (h, i) =>
      i !== nameCol &&
      isHeaderCandidate(h) &&
      idKeywords.some((k) => h === k || h.includes(k))
  );
  let deptCol = firstRow.findIndex(
    (h, i) =>
      i !== nameCol &&
      i !== idCol &&
      isHeaderCandidate(h) &&
      deptKeywords.some((k) => h.includes(k))
  );
  let companyCol = firstRow.findIndex(
    (h, i) =>
      i !== nameCol &&
      i !== idCol &&
      i !== deptCol &&
      isHeaderCandidate(h) &&
      (h === "pt" ||
        h === "pt." ||
        h === "nama pt" ||
        companyKeywords.some((k) => k !== "pt" && h.includes(k)))
  );
  const ticketCol = firstRow.findIndex(
    (h) => isHeaderCandidate(h) && ticketKeywords.some((k) => h.includes(k))
  );
  const weightCol = firstRow.findIndex(
    (h) => isHeaderCandidate(h) && weightKeywords.some((k) => h.includes(k))
  );

  const hasHeader =
    nameCol !== -1 ||
    idCol !== -1 ||
    deptCol !== -1 ||
    companyCol !== -1 ||
    firstRow[0] === "no" ||
    firstRow[0] === "no.";

  const startSearch = firstRow[0] === "no" || firstRow[0] === "no." ? 1 : 0;
  const sampleRow = (hasHeader ? rows[1] : rows[0]) || [];
  const col0Val = String(sampleRow[startSearch] ?? "").trim();
  const col1Val = String(sampleRow[startSearch + 1] ?? "").trim();

  if (nameCol === -1) {
    if (
      (idCol === startSearch || looksLikeParticipantId(col0Val)) &&
      col1Val &&
      !looksLikeParticipantId(col1Val)
    ) {
      idCol = startSearch;
      nameCol = startSearch + 1;
    } else {
      nameCol = startSearch;
      if (idCol === -1 && col1Val && looksLikeParticipantId(col1Val)) {
        idCol = startSearch + 1;
      }
    }
  }

  // Assign remaining columns cleanly for Bagian & PT if not explicitly named in headers
  const usedCols = new Set([nameCol, idCol, deptCol, companyCol, ticketCol, weightCol]);
  if (firstRow[0] === "no" || firstRow[0] === "no.") usedCols.add(0);

  const maxCols = Math.max(firstRow.length, sampleRow.length);
  for (let c = startSearch; c < maxCols; c++) {
    if (usedCols.has(c)) continue;
    if (deptCol === -1) {
      deptCol = c;
      usedCols.add(c);
    } else if (companyCol === -1) {
      companyCol = c;
      usedCols.add(c);
    }
  }

  const startRow = hasHeader ? 1 : 0;
  const now = Date.now();
  const result: WheelParticipant[] = [];

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    let rawName = String(row[nameCol] ?? "").trim();
    let rawId = idCol >= 0 ? String(row[idCol] ?? "").trim() : "";
    let rawDept = deptCol >= 0 ? String(row[deptCol] ?? "").trim() : "";
    const rawCompany = companyCol >= 0 ? String(row[companyCol] ?? "").trim() : "";

    // Final safety swap if rawName still looks like an ID while rawDept or rawId is a person name
    if (looksLikeParticipantId(rawName)) {
      if (rawId && !looksLikeParticipantId(rawId)) {
        const tmp = rawName;
        rawName = rawId;
        rawId = tmp;
      } else if (rawDept && !looksLikeParticipantId(rawDept)) {
        const tmp = rawName;
        rawName = rawDept;
        rawDept = rawId || "";
        rawId = tmp;
      }
    }

    if (!rawName) continue;

    const tickets = ticketCol >= 0 ? Math.max(1, Number(row[ticketCol]) || 1) : 1;
    const weight = weightCol >= 0 ? Math.max(0.1, Number(row[weightCol]) || 1) : 1;

    result.push({
      id: `part-xls-${now}-${r}-${Math.random().toString(36).slice(2, 6)}`,
      name: rawName,
      employeeId: rawId,
      department: rawDept,
      company: rawCompany,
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
    { Nama: "Ahmad Sutiawan", ID: "EMP-101", Bagian: "Departemen IT", PT: "PT Baja Perkasa Sentosa" },
    { Nama: "Yudi Latif", ID: "EMP-106", Bagian: "Operasional", PT: "PT Baja Perkasa Sentosa" },
    { Nama: "Citra Lestari", ID: "EMP-108", Bagian: "Finance & Accounting", PT: "PT Baja Perkasa Sentosa" },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws["!cols"] = [{ wch: 24 }, { wch: 14 }, { wch: 22 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, ws, "Daftar Peserta");
  XLSX.writeFile(wb, "template-peserta-undian-bps.xlsx");
}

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
      participants: parsed.participants.map((p, idx) => {
        let name = String(p.name || `Peserta ${idx + 1}`);
        let employeeId = String(p.employeeId || "");
        let department = String(p.department || "");
        const company = String(p.company || "");

        // Auto-repair older entries where ID was stored inside `name` or `department`
        if (looksLikeParticipantId(name) && department && !looksLikeParticipantId(department)) {
          employeeId = name;
          name = department;
          department = "";
        } else if (!employeeId && looksLikeParticipantId(department)) {
          employeeId = department;
          department = "";
        } else if (!employeeId && department.includes(" • ")) {
          const [first, ...rest] = department.split(" • ");
          if (looksLikeParticipantId(first)) {
            employeeId = first;
            department = rest.join(" • ");
          }
        }

        return {
          id: String(p.id || `part-${idx}`),
          name,
          employeeId,
          department,
          company,
          color: String(p.color || LUX_WHEEL_COLORS[idx % LUX_WHEEL_COLORS.length]),
          tickets: Math.max(0, Number(p.tickets) || 0),
          initialTickets: Math.max(1, Number(p.initialTickets) || Math.max(1, Number(p.tickets) || 1)),
          weight: Math.max(0.1, Number(p.weight) || 1),
          enabled: Boolean(p.enabled ?? true),
        };
      }),
      history: Array.isArray(parsed.history)
        ? parsed.history.map((h) => ({
            id: String(h.id || `win-${Math.random()}`),
            roundNumber: Number(h.roundNumber) || 1,
            participantId: String(h.participantId || ""),
            participantName: String(h.participantName || ""),
            employeeId: String(h.employeeId || ""),
            department: String(h.department || ""),
            company: String(h.company || ""),
            color: String(h.color || "#C89D28"),
            drawnAt: String(h.drawnAt || new Date().toISOString()),
          }))
        : [],
      settings: {
        ...DEFAULT_WHEEL_SETTINGS,
        ...(parsed.settings ?? {}),
        spinDurationSec:
          parsed.settings?.spinDurationSec === 6.5 || parsed.settings?.spinDurationSec === 11
            ? DEFAULT_WHEEL_SETTINGS.spinDurationSec
            : (parsed.settings?.spinDurationSec ?? DEFAULT_WHEEL_SETTINGS.spinDurationSec),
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
  const lines = history.map((h) => {
    const meta = [h.employeeId, h.department, h.company].filter(Boolean).join(" • ");
    return `#${h.roundNumber} | ${formatWinnerTimestamp(h.drawnAt)} | ${h.participantName}${
      meta ? ` (${meta})` : ""
    }`;
  });
  return [header, ...lines].join("\n");
}

export function exportWheelHistoryToCsv(history: WheelWinnerLog[], eventTitle: string): void {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [
    ["Putaran", "Waktu Undian", "Nama", "ID", "Bagian", "PT"].map(esc).join(","),
    ...history.map((h) =>
      [
        h.roundNumber,
        formatWinnerTimestamp(h.drawnAt),
        h.participantName,
        h.employeeId || "-",
        h.department || "-",
        h.company || "-",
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
    Nama: h.participantName,
    ID: h.employeeId || "-",
    Bagian: h.department || "-",
    PT: h.company || "-",
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws["!cols"] = [{ wch: 12 }, { wch: 22 }, { wch: 26 }, { wch: 14 }, { wch: 22 }, { wch: 26 }];
  XLSX.utils.book_append_sheet(wb, ws, "Riwayat Pemenang");
  XLSX.writeFile(
    wb,
    `riwayat-pemenang-${eventTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.xlsx`
  );
}

/**
 * Renders a crisp High-DPI Corporate Lux PNG certificate/proof capture (1200x720)
 * of the winning participant (Nama, ID, Bagian, PT, Event Title, Timestamp)
 * and triggers an immediate browser download.
 */
export async function downloadWinnerProofPng(params: {
  participant: WheelParticipant;
  eventTitle: string;
  roundNumber: number;
  drawnAtIso: string;
}): Promise<void> {
  if (typeof document === "undefined") return;

  const { participant, eventTitle, roundNumber, drawnAtIso } = params;
  const W = 1200;
  const H = 720;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // 1. Deep Obsidian Luxury Background
  const bg = ctx.createRadialGradient(W / 2, H * 0.25, 60, W / 2, H / 2, W * 0.72);
  bg.addColorStop(0, "#152038");
  bg.addColorStop(0.55, "#0B101D");
  bg.addColorStop(1, "#05070D");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 2. Subtle Gold Frame & Corner Accents
  ctx.strokeStyle = "rgba(212, 175, 55, 0.45)";
  ctx.lineWidth = 3;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  ctx.strokeStyle = "#F3DC94";
  ctx.lineWidth = 4;
  const cLen = 36;
  // Top-left
  ctx.beginPath();
  ctx.moveTo(32, 32 + cLen);
  ctx.lineTo(32, 32);
  ctx.lineTo(32 + cLen, 32);
  // Top-right
  ctx.moveTo(W - 32 - cLen, 32);
  ctx.lineTo(W - 32, 32);
  ctx.lineTo(W - 32, 32 + cLen);
  // Bottom-left
  ctx.moveTo(32, H - 32 - cLen);
  ctx.lineTo(32, H - 32);
  ctx.lineTo(32 + cLen, H - 32);
  // Bottom-right
  ctx.moveTo(W - 32 - cLen, H - 32);
  ctx.lineTo(W - 32, H - 32);
  ctx.lineTo(W - 32, H - 32 - cLen);
  ctx.stroke();

  // 3. Optional BPS Logo at Top-Center
  let headerY = 92;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = "/logo-bps.png";
    });
    const logoH = 56;
    const logoW = (img.width / img.height) * logoH;
    ctx.drawImage(img, W / 2 - logoW / 2, 62, logoW, logoH);
    headerY = 148;
  } catch {
    headerY = 104;
  }

  // 4. Header Labels
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#D4AF37";
  ctx.font = "700 18px system-ui, -apple-system, sans-serif";
  ctx.fillText("BUKTI RESMI PEMENANG UNDIAN", W / 2, headerY);

  ctx.fillStyle = "rgba(226, 232, 240, 0.85)";
  ctx.font = "600 22px system-ui, -apple-system, sans-serif";
  ctx.fillText(eventTitle.toUpperCase(), W / 2, headerY + 36);

  // Decorative gold divider
  const divGrad = ctx.createLinearGradient(W / 2 - 220, 0, W / 2 + 220, 0);
  divGrad.addColorStop(0, "rgba(212,175,55,0)");
  divGrad.addColorStop(0.5, "#F3DC94");
  divGrad.addColorStop(1, "rgba(212,175,55,0)");
  ctx.fillStyle = divGrad;
  ctx.fillRect(W / 2 - 220, headerY + 62, 440, 2);

  // 5. Big Gold Winner Name
  const nameY = headerY + 148;
  const nameGrad = ctx.createLinearGradient(W / 2 - 300, nameY - 40, W / 2 + 300, nameY + 40);
  nameGrad.addColorStop(0, "#F7E6AD");
  nameGrad.addColorStop(0.5, "#D4AF37");
  nameGrad.addColorStop(1, "#FFF2C2");
  ctx.fillStyle = nameGrad;

  let nameFontSize = 68;
  ctx.font = `800 ${nameFontSize}px system-ui, -apple-system, sans-serif`;
  while (nameFontSize > 34 && ctx.measureText(participant.name).width > W - 160) {
    nameFontSize -= 2;
    ctx.font = `800 ${nameFontSize}px system-ui, -apple-system, sans-serif`;
  }
  ctx.shadowColor = "rgba(212, 175, 55, 0.3)";
  ctx.shadowBlur = 24;
  ctx.fillText(participant.name, W / 2, nameY);
  ctx.shadowBlur = 0;

  // 6. 3 Info Cards: ID, Bagian, PT
  const cardW = 330;
  const cardH = 104;
  const gap = 24;
  const startX = (W - (cardW * 3 + gap * 2)) / 2;
  const cardY = nameY + 78;

  const cards = [
    { label: "ID KARYAWAN", value: participant.employeeId || "-", color: "#F3DC94" },
    { label: "BAGIAN / DEPARTMENT", value: participant.department || "-", color: "#FFFFFF" },
    { label: "PERUSAHAAN / PT", value: participant.company || "-", color: "#6EE7B7" },
  ];

  cards.forEach((c, idx) => {
    const x = startX + idx * (cardW + gap);
    ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
    ctx.strokeStyle = "rgba(212, 175, 55, 0.3)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, cardY, cardW, cardH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#94A3B8";
    ctx.font = "700 13px system-ui, -apple-system, sans-serif";
    ctx.fillText(c.label, x + cardW / 2, cardY + 32);

    ctx.fillStyle = c.color;
    let valFont = 22;
    ctx.font = `700 ${valFont}px system-ui, -apple-system, sans-serif`;
    while (valFont > 14 && ctx.measureText(c.value).width > cardW - 28) {
      valFont -= 1;
      ctx.font = `700 ${valFont}px system-ui, -apple-system, sans-serif`;
    }
    ctx.fillText(c.value, x + cardW / 2, cardY + 68);
  });

  // 7. Footer Timestamp & Round Metadata
  ctx.fillStyle = "#94A3B8";
  ctx.font = "500 16px ui-monospace, monospace";
  ctx.fillText(
    `Putaran #${roundNumber}  •  ${formatWinnerTimestamp(drawnAtIso)}`,
    W / 2,
    H - 72
  );

  // Trigger download
  const safeName = participant.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const link = document.createElement("a");
  link.download = `bukti-pemenang-putaran-${roundNumber}-${safeName || "peserta"}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}
