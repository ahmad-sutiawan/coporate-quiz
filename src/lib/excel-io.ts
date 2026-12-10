"use client";

import * as XLSX from "xlsx";
import type { Question, QuestionType, QuizPackage, RoomExportData } from "@/types/quiz";

/**
 * Resize and compress a logo image client-side so it stays under ~120KB Base64
 * without needing any file storage or database.
 */
export async function compressLogoFile(file: File): Promise<string> {
  if (file.type === "image/svg+xml") {
    const text = await file.text();
    const b64 = btoa(unescape(encodeURIComponent(text)));
    const dataUrl = `data:image/svg+xml;base64,${b64}`;
    if (dataUrl.length > 200_000) {
      throw new Error("File SVG terlalu besar (maks 150KB).");
    }
    return dataUrl;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file logo."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("File bukan gambar yang valid."));
      img.onload = () => {
        const maxDim = 256;
        const ratio = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas tidak tersedia."));
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/webp", 0.85);
        if (dataUrl.length > 200_000) {
          resolve(canvas.toDataURL("image/jpeg", 0.78));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Download an Excel template (.xlsx) for bulk authoring BPS QUIZ questions.
 */
export function downloadQuestionTemplateXlsx() {
  const rows = [
    {
      Type: "MULTIPLE_CHOICE",
      Prompt: "Hari Statistik Nasional diperingati setiap tanggal berapa?",
      OptionA: "17 Agustus",
      OptionB: "26 September",
      OptionC: "20 Oktober",
      OptionD: "10 November",
      Correct: "B",
      TimeLimitSec: 20,
      Points: 1000,
      Explanation: "Hari Statistik Nasional diperingati setiap 26 September.",
    },
    {
      Type: "TRUE_FALSE",
      Prompt: "IHK adalah indikator utama pengukuran inflasi bulanan.",
      OptionA: "Benar",
      OptionB: "Salah",
      OptionC: "",
      OptionD: "",
      Correct: "A",
      TimeLimitSec: 15,
      Points: 1000,
      Explanation: "Indeks Harga Konsumen (IHK) menjadi dasar penghitungan inflasi.",
    },
    {
      Type: "MULTI_SELECT",
      Prompt: "Pilih semua sensus berkala 10 tahunan BPS:",
      OptionA: "Sensus Penduduk",
      OptionB: "Sensus Pertanian",
      OptionC: "Sensus Ekonomi",
      OptionD: "Sensus Pariwisata",
      Correct: "A,B,C",
      TimeLimitSec: 25,
      Points: 1500,
      Explanation: "Tiga sensus besar adalah Penduduk, Pertanian, dan Ekonomi.",
    },
    {
      Type: "SHORT_TEXT",
      Prompt: "Singkatan dari Produk Domestik Bruto adalah...",
      OptionA: "",
      OptionB: "",
      OptionC: "",
      OptionD: "",
      Correct: "PDB|GDP|Produk Domestik Bruto",
      TimeLimitSec: 20,
      Points: 1000,
      Explanation: "Jawaban diterima: PDB atau GDP.",
    },
    {
      Type: "POLL",
      Prompt: "Pilar digital mana yang paling Anda nantikan tahun ini?",
      OptionA: "Otomatisasi Data",
      OptionB: "Satu Data API",
      OptionC: "AI Analytics",
      OptionD: "Dashboard Interaktif",
      Correct: "",
      TimeLimitSec: 20,
      Points: 0,
      Explanation: "Polling tanpa skor.",
    },
  ];

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Questions");
  XLSX.writeFile(wb, "BPS_QUIZ_Template_Soal.xlsx");
}

/**
 * Parse .xlsx or .csv file into Question[]
 */
export async function importQuestionsFromSpreadsheet(file: File): Promise<Question[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

  const validTypes: QuestionType[] = ["MULTIPLE_CHOICE", "MULTI_SELECT", "TRUE_FALSE", "SHORT_TEXT", "POLL"];
  const questions: Question[] = [];

  rows.forEach((row, idx) => {
    const prompt = String(row.Prompt ?? row.Pertanyaan ?? "").trim();
    if (!prompt) return;

    const rawType = String(row.Type ?? row.Tipe ?? "MULTIPLE_CHOICE").trim().toUpperCase() as QuestionType;
    const type: QuestionType = validTypes.includes(rawType) ? rawType : "MULTIPLE_CHOICE";

    const optionKeys = ["A", "B", "C", "D", "E", "F"];
    const options =
      type === "SHORT_TEXT"
        ? []
        : optionKeys
            .map((k) => {
              const txt = String(row[`Option${k}`] ?? row[`Opsi${k}`] ?? "").trim();
              return txt ? { id: k, text: txt } : null;
            })
            .filter((x): x is { id: string; text: string } => Boolean(x));

    if (type === "TRUE_FALSE" && options.length < 2) {
      options.splice(0, options.length, { id: "A", text: "Benar" }, { id: "B", text: "Salah" });
    }

    const rawCorrect = String(row.Correct ?? row.Kunci ?? "").trim();
    const correctOptionIds =
      type === "SHORT_TEXT" || type === "POLL"
        ? []
        : rawCorrect
            .split(/[,;|]/)
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean);

    const acceptedTexts =
      type === "SHORT_TEXT"
        ? rawCorrect
            .split(/[|;,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    const timeLimitSec = Math.max(5, Math.min(180, Number(row.TimeLimitSec ?? row.Waktu ?? 20) || 20));
    const points = type === "POLL" ? 0 : Math.max(0, Math.min(5000, Number(row.Points ?? row.Poin ?? 1000) || 1000));
    const explanation = String(row.Explanation ?? row.Penjelasan ?? "").trim() || undefined;

    questions.push({
      id: `imp_${Date.now()}_${idx}`,
      type,
      prompt,
      options,
      correctOptionIds,
      acceptedTexts,
      timeLimitSec,
      points,
      explanation,
    });
  });

  if (questions.length === 0) {
    throw new Error("Tidak ada baris soal valid yang ditemukan di file spreadsheet.");
  }

  return questions;
}

/**
 * Download full QuizPackage as reusable .json file
 */
export function exportQuizPackageJson(pkg: QuizPackage) {
  const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${pkg.title.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40)}_BPS_QUIZ.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Export full post-event analytics into a 3-sheet Corporate Excel (.xlsx) workbook
 */
export function exportSessionToExcel(data: RoomExportData) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Leaderboard
  const leaderboardRows = data.leaderboard.map((entry) => {
    const player = data.players.find((p) => p.id === entry.playerId);
    const totalQ = data.meta.totalQuestions || 1;
    return {
      Peringkat: entry.rank,
      Nama: entry.name,
      Email: entry.email || "-",
      Department: entry.unit || "-",
      "NIP / Identifier": entry.identifier || "-",
      "Total Skor": entry.score,
      "Jawaban Benar": entry.correctCount,
      "Akurasi (%)": Math.round((entry.correctCount / totalQ) * 100),
      "Total Waktu (dtk)": Number((entry.totalResponseMs / 1000).toFixed(2)),
      "Rata-rata Respon (dtk)": Number((entry.avgResponseMs / 1000).toFixed(2)),
      "Tab Switch (Self-Paced)": player?.tabSwitches ?? 0,
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(leaderboardRows), "Leaderboard");

  // Sheet 2: Question Analytics
  const analyticsRows = data.questionAnalytics.map((qa) => ({
    "No Soal": qa.index + 1,
    Tipe: qa.type,
    Pertanyaan: qa.prompt,
    "Total Menjawab": qa.totalAnswered,
    "Jumlah Benar": qa.correctCount,
    "Akurasi (%)": qa.accuracyPercent,
    "Rata-rata Respon (dtk)": Number((qa.avgResponseMs / 1000).toFixed(2)),
    "Distribusi Opsi": Object.entries(qa.distribution)
      .map(([k, v]) => `${k}: ${v}`)
      .join(" | "),
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(analyticsRows), "Analitik Soal");

  // Sheet 3: Raw Matrix (Participant x Question)
  const matrixRows = data.leaderboard.map((entry) => {
    const row: Record<string, string | number> = {
      Peringkat: entry.rank,
      Nama: entry.name,
      Email: entry.email || "-",
      Department: entry.unit || "-",
      TotalSkor: entry.score,
    };
    data.questionAnalytics.forEach((qa) => {
      const ans = (data.answersByQuestion[qa.index] ?? []).find((a) => a.playerId === entry.playerId);
      if (!ans) {
        row[`Q${qa.index + 1}`] = "-";
      } else {
        const picked = ans.selectedOptionIds?.join(",") || ans.textAnswer || "-";
        row[`Q${qa.index + 1}`] = `${picked} (${ans.isCorrect ? "✓" : "✗"} +${ans.pointsEarned})`;
      }
    });
    return row;
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(matrixRows), "Detail Jawaban");

  const safeTitle = data.meta.title.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32);
  XLSX.writeFile(wb, `BPS_QUIZ_Report_${data.meta.pin}_${safeTitle}.xlsx`);
}

export function exportLeaderboardToCsv(data: RoomExportData) {
  const headers = ["Peringkat", "Nama", "Email", "Department", "NIP/ID", "Skor", "Benar", "Total Waktu (dtk)", "Rata-rata Respon (ms)"];
  const lines = [headers.join(",")];
  for (const e of data.leaderboard) {
    lines.push(
      [
        e.rank,
        `"${(e.name || "").replace(/"/g, '""')}"`,
        `"${(e.email || "").replace(/"/g, '""')}"`,
        `"${(e.unit || "").replace(/"/g, '""')}"`,
        `"${(e.identifier || "").replace(/"/g, '""')}"`,
        e.score,
        e.correctCount,
        Number((e.totalResponseMs / 1000).toFixed(2)),
        e.avgResponseMs,
      ].join(",")
    );
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `BPS_QUIZ_Leaderboard_${data.meta.pin}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
