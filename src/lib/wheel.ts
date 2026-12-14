import * as XLSX from "xlsx";

export const TWO_PI = Math.PI * 2;
export const POINTER_ANGLE = Math.PI * 1.5; // 12 o'clock (top) in Canvas 2D coordinates

export const WHEEL_STORAGE_KEY = "bps_lucky_wheel_state_v1";

export type WheelProbabilityMode = "weight" | "stock";

export interface WheelPrize {
  id: string;
  name: string;
  color: string;
  stock: number;
  initialStock: number;
  weight: number;
  enabled: boolean;
}

export interface WheelWinnerLog {
  id: string;
  roundNumber: number;
  prizeId: string;
  prizeName: string;
  prizeColor: string;
  winnerNote: string;
  drawnAt: string; // ISO timestamp
}

export interface WheelSettings {
  autoDisableWhenEmpty: boolean;
  probabilityMode: WheelProbabilityMode;
  spinDurationSec: number;
  soundEnabled: boolean;
  showStockOnWheel: boolean;
}

export interface WheelPersistedState {
  eventTitle: string;
  prizes: WheelPrize[];
  history: WheelWinnerLog[];
  settings: WheelSettings;
}

export interface WheelSegment {
  prize: WheelPrize;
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
  autoDisableWhenEmpty: true,
  probabilityMode: "weight",
  spinDurationSec: 6.5,
  soundEnabled: true,
  showStockOnWheel: true,
};

export function createDefaultPrizes(): WheelPrize[] {
  return [
    {
      id: "prize-grand",
      name: "Logam Mulia 5gr",
      color: "#C89D28",
      stock: 1,
      initialStock: 1,
      weight: 1,
      enabled: true,
    },
    {
      id: "prize-phone",
      name: "Smartphone Flagship",
      color: "#1A3A6E",
      stock: 2,
      initialStock: 2,
      weight: 2,
      enabled: true,
    },
    {
      id: "prize-watch",
      name: "Smartwatch Executive",
      color: "#0F6B54",
      stock: 3,
      initialStock: 3,
      weight: 3,
      enabled: true,
    },
    {
      id: "prize-voucher500",
      name: "Voucher Rp 500.000",
      color: "#8C233A",
      stock: 5,
      initialStock: 5,
      weight: 4,
      enabled: true,
    },
    {
      id: "prize-voucher250",
      name: "Voucher Rp 250.000",
      color: "#6B3FA0",
      stock: 8,
      initialStock: 8,
      weight: 5,
      enabled: true,
    },
    {
      id: "prize-hiburan",
      name: "Merchandise Eksklusif",
      color: "#166078",
      stock: 10,
      initialStock: 10,
      weight: 6,
      enabled: true,
    },
  ];
}

export function createInitialWheelState(): WheelPersistedState {
  return {
    eventTitle: "Undian Hadiah Resmi BPS",
    prizes: createDefaultPrizes(),
    history: [],
    settings: { ...DEFAULT_WHEEL_SETTINGS },
  };
}

export function normalizeAngle(rad: number): number {
  const m = rad % TWO_PI;
  return m < 0 ? m + TWO_PI : m;
}

/**
 * Filter prizes eligible to appear on the wheel.
 */
export function getEligiblePrizes(
  prizes: WheelPrize[],
  autoDisableWhenEmpty: boolean
): WheelPrize[] {
  return prizes.filter((p) => {
    if (!p.enabled) return false;
    if (autoDisableWhenEmpty && p.stock <= 0) return false;
    return true;
  });
}

/**
 * Compute proportional angular segments (total exactly 2π).
 */
export function computeWheelSegments(
  prizes: WheelPrize[],
  mode: WheelProbabilityMode
): WheelSegment[] {
  if (prizes.length === 0) return [];

  const weights = prizes.map((p) => {
    if (mode === "stock") {
      return Math.max(1, p.stock);
    }
    return Math.max(0.1, Number(p.weight) || 1);
  });

  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  let cursor = 0;

  return prizes.map((prize, idx) => {
    const effectiveWeight = weights[idx];
    const probability = effectiveWeight / totalWeight;
    const sweepAngle = idx === prizes.length - 1 ? TWO_PI - cursor : probability * TWO_PI;
    const startAngle = cursor;
    const endAngle = startAngle + sweepAngle;
    cursor = endAngle;

    return {
      prize,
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

/**
 * Securely generate a float in [0, 1) using crypto.getRandomValues when available.
 */
function secureRandom(): number {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  }
  return Math.random();
}

/**
 * Pick a winning segment strictly according to its probability weight and compute
 * the exact target rotation angle (with 6–9 full clockwise spins) so that the wheel
 * stops cleanly inside the winning segment (never ambiguously on a boundary line).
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
    throw new Error("Tidak ada hadiah aktif untuk diundi.");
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
  // Safe interior margin (18%..82% of segment sweep) so needle never rests on a pin
  const interiorRatio = 0.18 + randomFn() * 0.64;
  const targetLocalAngle = winnerSegment.startAngle + winnerSegment.sweepAngle * interiorRatio;

  const desiredMod = normalizeAngle(POINTER_ANGLE - targetLocalAngle);
  const currentMod = normalizeAngle(currentRotation);
  const deltaMod = normalizeAngle(desiredMod - currentMod);
  const fullSpins = 6 + Math.floor(randomFn() * 4); // 6..9 full rotations

  const targetRotation = currentRotation + fullSpins * TWO_PI + deltaMod;

  return {
    winnerIndex,
    winnerSegment,
    targetRotation,
  };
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
    if (!Array.isArray(parsed.prizes)) return createInitialWheelState();

    return {
      eventTitle:
        typeof parsed.eventTitle === "string" && parsed.eventTitle.trim()
          ? parsed.eventTitle
          : "Undian Hadiah Resmi BPS",
      prizes: parsed.prizes.map((p, idx) => ({
        id: String(p.id || `prize-${idx}`),
        name: String(p.name || `Hadiah ${idx + 1}`),
        color: String(p.color || LUX_WHEEL_COLORS[idx % LUX_WHEEL_COLORS.length]),
        stock: Math.max(0, Number(p.stock) || 0),
        initialStock: Math.max(1, Number(p.initialStock) || Math.max(1, Number(p.stock) || 1)),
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
      `#${h.roundNumber} | ${formatWinnerTimestamp(h.drawnAt)} | ${h.prizeName}${
        h.winnerNote ? ` — ${h.winnerNote}` : ""
      }`
  );
  return [header, ...lines].join("\n");
}

export function exportWheelHistoryToCsv(history: WheelWinnerLog[], eventTitle: string): void {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [
    ["Putaran", "Waktu Undian", "Hadiah", "Catatan / Pemenang"].map(esc).join(","),
    ...history.map((h) =>
      [h.roundNumber, formatWinnerTimestamp(h.drawnAt), h.prizeName, h.winnerNote || "-"]
        .map(esc)
        .join(",")
    ),
  ];
  const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `riwayat-undian-${eventTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportWheelHistoryToXlsx(history: WheelWinnerLog[], eventTitle: string): void {
  const sheetRows = history.map((h) => ({
    "No. Putaran": h.roundNumber,
    "Waktu Undian": formatWinnerTimestamp(h.drawnAt),
    "Hadiah Didapat": h.prizeName,
    "Catatan / Pemenang": h.winnerNote || "-",
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws["!cols"] = [{ wch: 14 }, { wch: 24 }, { wch: 30 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, ws, "Riwayat Pemenang");
  XLSX.writeFile(
    wb,
    `riwayat-undian-${eventTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.xlsx`
  );
}
