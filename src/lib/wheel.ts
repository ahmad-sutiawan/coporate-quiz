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

export interface WheelActiveSpin {
  spinId: string;
  startedAt: number; // Authoritative server timestamp (ms)
  durationMs: number;
  easePower: number;
  startRotation: number;
  targetRotation: number;
  winnerParticipantId: string;
  winnerSnapshot: WheelParticipant;
}

export interface WheelLiveState {
  channelId: string;
  stageKey: string;
  activeTemplateId: string | null;
  activeTemplateName: string | null;
  eventTitle: string;
  participants: WheelParticipant[];
  history: WheelWinnerLog[];
  settings: WheelSettings;
  currentRotation: number;
  activeSpin: WheelActiveSpin | null;
  version: number;
  updatedAt: number;
}

export interface WheelStagePublicState {
  eventTitle: string;
  participants: WheelParticipant[];
  settings: WheelSettings;
  currentRotation: number;
  activeSpin: WheelActiveSpin | null;
  historyCount: number;
  lastWinner: WheelWinnerLog | null;
  version: number;
  serverTime: number;
}

export interface WheelTemplate {
  id: string;
  name: string;
  description: string;
  eventTitle: string;
  participants: WheelParticipant[];
  settings: WheelSettings;
  history: WheelWinnerLog[];
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface WheelTemplateSummary {
  id: string;
  name: string;
  description: string;
  eventTitle: string;
  participantCount: number;
  activeCount: number;
  historyCount: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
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
  "#1E7E45", // Enterprise Emerald Green
  "#1D6FA5", // Executive Blue
  "#C9701B", // Corporate Amber
  "#1E2D45", // Deep Executive Navy
  "#1A7F8A", // Slate Teal
  "#B8242E", // Crimson Accent
  "#4E627C", // Steel Blue-Gray
  "#B5861D", // Brushed Gold
  "#2B547E", // Cerulean Navy
  "#2D6A4F", // Deep Forest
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
    eventTitle: "Undian Doorprize BPS",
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

    const rawTitle =
      typeof parsed.eventTitle === "string" && parsed.eventTitle.trim()
        ? parsed.eventTitle.trim()
        : "Undian Doorprize BPS";
    const cleanedTitle =
      rawTitle === "Undian Doorprize Resmi BPS" ? "Undian Doorprize BPS" : rawTitle;

    return {
      eventTitle: cleanedTitle,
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

  // 1. Crisp Enterprise Light Surface Background
  ctx.fillStyle = "#EEF2F7";
  ctx.fillRect(0, 0, W, H);

  // Main White Official Certificate Card
  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = "#CBD5E1";
  ctx.lineWidth = 2;
  ctx.fillRect(36, 36, W - 72, H - 72);
  ctx.strokeRect(36, 36, W - 72, H - 72);

  // 2. Deep Executive Navy Header Banner + Crisp Gold Accent Line
  ctx.fillStyle = "#1E2D45";
  ctx.fillRect(36, 36, W - 72, 128);
  ctx.fillStyle = "#C99A2E";
  ctx.fillRect(36, 164, W - 72, 5);

  // 3. BPS Logo on left of Navy Header
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = "/logo-bps.png";
    });
    const logoH = 54;
    const logoW = (img.width / img.height) * logoH;
    ctx.drawImage(img, 76, 73, logoW, logoH);
  } catch {
    // Ignore if logo fails to load
  }

  // 4. Header Title inside Navy Banner
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#E8C86B";
  ctx.font = '600 15px "IBM Plex Sans", -apple-system, sans-serif';
  ctx.fillText("BUKTI RESMI PEMENANG UNDIAN", W - 76, 86);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = '700 24px "IBM Plex Sans", -apple-system, sans-serif';
  ctx.fillText(eventTitle.toUpperCase(), W - 76, 122);

  // 5. Center Official Winner Section
  ctx.textAlign = "center";
  ctx.fillStyle = "#64748B";
  ctx.font = '600 15px "IBM Plex Sans", -apple-system, sans-serif';
  ctx.fillText("SELAMAT KEPADA PEMENANG TERPILIH", W / 2, 232);

  const nameY = 310;
  ctx.fillStyle = "#0F172A";
  let nameFontSize = 64;
  ctx.font = `700 ${nameFontSize}px "IBM Plex Sans", -apple-system, sans-serif`;
  while (nameFontSize > 34 && ctx.measureText(participant.name).width > W - 180) {
    nameFontSize -= 2;
    ctx.font = `700 ${nameFontSize}px "IBM Plex Sans", -apple-system, sans-serif`;
  }
  ctx.fillText(participant.name, W / 2, nameY);

  // Crisp gold underline beneath winner name
  ctx.fillStyle = "#C99A2E";
  ctx.fillRect(W / 2 - 110, nameY + 46, 220, 4);

  // 6. 3 Enterprise KPI-style Info Cards: ID, Bagian, PT
  const cardW = 328;
  const cardH = 112;
  const gap = 22;
  const startX = (W - (cardW * 3 + gap * 2)) / 2;
  const cardY = 406;

  const cards = [
    { label: "ID KARYAWAN", value: participant.employeeId || "-", accent: "#1D6FA5", text: "#0F172A" },
    { label: "BAGIAN / DEPARTMENT", value: participant.department || "-", accent: "#C99A2E", text: "#0F172A" },
    { label: "PERUSAHAAN / PT", value: participant.company || "-", accent: "#1E7E45", text: "#1E7E45" },
  ];

  cards.forEach((c, idx) => {
    const x = startX + idx * (cardW + gap);
    ctx.fillStyle = "#F8FAFC";
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1.5;
    ctx.fillRect(x, cardY, cardW, cardH);
    ctx.strokeRect(x, cardY, cardW, cardH);

    // 3px top accent stripe
    ctx.fillStyle = c.accent;
    ctx.fillRect(x, cardY, cardW, 3.5);

    ctx.fillStyle = "#64748B";
    ctx.font = '600 12px "IBM Plex Sans", -apple-system, sans-serif';
    ctx.fillText(c.label, x + cardW / 2, cardY + 34);

    ctx.fillStyle = c.text;
    let valFont = 22;
    ctx.font = `700 ${valFont}px "IBM Plex Sans", -apple-system, sans-serif`;
    while (valFont > 14 && ctx.measureText(c.value).width > cardW - 28) {
      valFont -= 1;
      ctx.font = `700 ${valFont}px "IBM Plex Sans", -apple-system, sans-serif`;
    }
    ctx.fillText(c.value, x + cardW / 2, cardY + 74);
  });

  // 7. Footer Divider & Timestamp
  ctx.fillStyle = "#E2E8F0";
  ctx.fillRect(76, H - 118, W - 152, 1.5);

  ctx.fillStyle = "#475569";
  ctx.font = '500 15px "IBM Plex Sans", -apple-system, sans-serif';
  ctx.fillText(
    `Putaran #${roundNumber}  •  ${formatWinnerTimestamp(drawnAtIso)}`,
    W / 2,
    H - 78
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

export function generateWheelStageKey(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  let out = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint8Array(24);
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length; i++) {
      out += alphabet[buf[i] % alphabet.length];
    }
    return out;
  }
  for (let i = 0; i < 24; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function createInitialWheelLiveState(stageKey?: string): WheelLiveState {
  const initial = createInitialWheelState();
  return {
    channelId: "default",
    stageKey: stageKey || generateWheelStageKey(),
    activeTemplateId: null,
    activeTemplateName: null,
    eventTitle: initial.eventTitle,
    participants: initial.participants,
    history: initial.history,
    settings: initial.settings,
    currentRotation: 0,
    activeSpin: null,
    version: 1,
    updatedAt: Date.now(),
  };
}

export function toWheelStagePublicState(
  live: WheelLiveState,
  serverTime: number = Date.now()
): WheelStagePublicState {
  return {
    eventTitle: live.eventTitle,
    participants: live.participants,
    settings: live.settings,
    currentRotation: live.currentRotation,
    activeSpin: live.activeSpin,
    historyCount: live.history.length,
    lastWinner: live.history[0] ?? null,
    version: live.version,
    serverTime,
  };
}

export function toWheelTemplateSummary(tpl: WheelTemplate): WheelTemplateSummary {
  const activeCount = getEligibleParticipants(
    tpl.participants,
    tpl.settings.autoRemoveWinner
  ).length;
  return {
    id: tpl.id,
    name: tpl.name,
    description: tpl.description,
    eventTitle: tpl.eventTitle,
    participantCount: tpl.participants.length,
    activeCount,
    historyCount: tpl.history.length,
    createdBy: tpl.createdBy,
    createdAt: tpl.createdAt,
    updatedAt: tpl.updatedAt,
  };
}

/**
 * Server-authoritative deterministic spin plan shared by Admin Panel & Stage Screen.
 * Both screens animate using `elapsed = serverNow - startedAt`, guaranteeing
 * identical rotation curves and identical winning participant.
 */
export function createServerSpinPlan(
  participants: WheelParticipant[],
  settings: WheelSettings,
  currentRotation: number,
  now: number = Date.now(),
  randomFn: () => number = secureRandom
): WheelActiveSpin {
  const eligible = getEligibleParticipants(participants, settings.autoRemoveWinner);
  if (eligible.length === 0) {
    throw new Error("Tidak ada peserta aktif untuk diundi.");
  }

  const segments = computeWheelSegments(eligible, settings.probabilityMode);
  const startRotation = normalizeAngle(currentRotation);
  const { winnerSegment, targetRotation } = pickWeightedSpinTarget(
    segments,
    startRotation,
    randomFn
  );

  const durationJitter = 0.92 + randomFn() * 0.24;
  const durationMs = Math.round(
    Math.max(7000, Math.min(28000, settings.spinDurationSec * 1000 * durationJitter))
  );
  const easePower = Number((4.15 + randomFn() * 0.7).toFixed(4));

  return {
    spinId: `spin-${now}-${Math.floor(randomFn() * 1e6).toString(36)}`,
    startedAt: now + 250, // 250ms sync buffer so stage & admin launch smoothly together
    durationMs,
    easePower,
    startRotation,
    targetRotation,
    winnerParticipantId: winnerSegment.participant.id,
    winnerSnapshot: { ...winnerSegment.participant },
  };
}

export function exportParticipantsToXlsx(
  participants: WheelParticipant[],
  filenameBase: string
): void {
  const rows = participants.map((p, idx) => ({
    No: idx + 1,
    Nama: p.name,
    ID: p.employeeId || "",
    Bagian: p.department || "",
    PT: p.company || "",
    Kupon: p.tickets,
    Bobot: p.weight,
    Status: p.enabled ? "Aktif" : "Nonaktif",
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [
    { wch: 6 },
    { wch: 26 },
    { wch: 16 },
    { wch: 22 },
    { wch: 26 },
    { wch: 8 },
    { wch: 8 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "Daftar Peserta");
  const slug = filenameBase.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  XLSX.writeFile(wb, `daftar-peserta-${slug || "bps"}.xlsx`);
}

export function sanitizeWheelParticipants(input: unknown): WheelParticipant[] {
  if (!Array.isArray(input)) return [];
  return input
    .slice(0, 5000)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((p, idx) => {
      const tickets = Math.max(0, Math.min(10000, Number(p.tickets) || 0));
      const initialTickets = Math.max(1, Math.min(10000, Number(p.initialTickets) || Math.max(1, tickets)));
      const rawColor = String(p.color || "").trim();
      const safeColor = /^#[0-9A-Fa-f]{3,8}$/.test(rawColor)
        ? rawColor
        : LUX_WHEEL_COLORS[idx % LUX_WHEEL_COLORS.length];
      return {
        id: String(p.id || `part-${Date.now()}-${idx}`).slice(0, 80),
        name: (String(p.name || `Peserta ${idx + 1}`).trim() || `Peserta ${idx + 1}`).slice(0, 120),
        employeeId: String(p.employeeId || "").trim().slice(0, 60),
        department: String(p.department || "").trim().slice(0, 100),
        company: String(p.company || "").trim().slice(0, 120),
        color: safeColor,
        tickets,
        initialTickets,
        weight: Math.max(0.1, Math.min(1000, Number(p.weight) || 1)),
        enabled: Boolean(p.enabled ?? true),
      };
    });
}

export function sanitizeWheelSettings(input: unknown): WheelSettings {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<WheelSettings>;
  const dur = Number(raw.spinDurationSec);
  return {
    autoRemoveWinner:
      typeof raw.autoRemoveWinner === "boolean"
        ? raw.autoRemoveWinner
        : DEFAULT_WHEEL_SETTINGS.autoRemoveWinner,
    probabilityMode: raw.probabilityMode === "tickets" ? "tickets" : "weight",
    spinDurationSec: Number.isFinite(dur)
      ? Math.max(6, Math.min(28, dur))
      : DEFAULT_WHEEL_SETTINGS.spinDurationSec,
    soundEnabled:
      typeof raw.soundEnabled === "boolean"
        ? raw.soundEnabled
        : DEFAULT_WHEEL_SETTINGS.soundEnabled,
    showTicketsOnWheel:
      typeof raw.showTicketsOnWheel === "boolean"
        ? raw.showTicketsOnWheel
        : DEFAULT_WHEEL_SETTINGS.showTicketsOnWheel,
  };
}

export function sanitizeWheelHistory(input: unknown): WheelWinnerLog[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((h, idx) => ({
      id: String(h.id || `win-${Date.now()}-${idx}`),
      roundNumber: Math.max(1, Number(h.roundNumber) || idx + 1),
      participantId: String(h.participantId || ""),
      participantName: String(h.participantName || ""),
      employeeId: String(h.employeeId || ""),
      department: String(h.department || ""),
      company: String(h.company || ""),
      color: String(h.color || "#C89D28"),
      drawnAt: String(h.drawnAt || new Date().toISOString()),
    }));
}
