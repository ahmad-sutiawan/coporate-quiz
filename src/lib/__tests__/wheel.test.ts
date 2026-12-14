import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  TWO_PI,
  WheelParticipant,
  computeWheelSegments,
  createDefaultParticipants,
  getEligibleParticipants,
  getSegmentAtRotation,
  parseBulkParticipants,
  parseParticipantsFromExcelBuffer,
  pickWeightedSpinTarget,
} from "@/lib/wheel";

describe("Spinning Wheel Participant Engine", () => {
  it("filters out disabled and zero-ticket participants when autoRemoveWinner is enabled", () => {
    const list: WheelParticipant[] = [
      { id: "1", name: "Ahmad", department: "IT", color: "#C89D28", tickets: 1, initialTickets: 1, weight: 1, enabled: true },
      { id: "2", name: "Budi", department: "Ops", color: "#1A3A6E", tickets: 0, initialTickets: 1, weight: 1, enabled: true },
      { id: "3", name: "Citra", department: "HR", color: "#0F6B54", tickets: 2, initialTickets: 2, weight: 1, enabled: false },
    ];

    expect(getEligibleParticipants(list, true).map((p) => p.id)).toEqual(["1"]);
    expect(getEligibleParticipants(list, false).map((p) => p.id)).toEqual(["1", "2"]);
  });

  it("computes proportional segments summing exactly to 2π in weight and tickets modes", () => {
    const list: WheelParticipant[] = [
      { id: "a", name: "A", department: "", color: "#111", tickets: 1, initialTickets: 1, weight: 1, enabled: true },
      { id: "b", name: "B", department: "", color: "#222", tickets: 9, initialTickets: 9, weight: 3, enabled: true },
    ];

    const byWeight = computeWheelSegments(list, "weight");
    expect(byWeight).toHaveLength(2);
    expect(byWeight[0].probability).toBeCloseTo(0.25, 6);
    expect(byWeight[1].probability).toBeCloseTo(0.75, 6);
    expect(byWeight[1].endAngle).toBeCloseTo(TWO_PI, 8);

    const byTickets = computeWheelSegments(list, "tickets");
    expect(byTickets[0].probability).toBeCloseTo(0.1, 6);
    expect(byTickets[1].probability).toBeCloseTo(0.9, 6);
    expect(byTickets[1].endAngle).toBeCloseTo(TWO_PI, 8);
  });

  it("parses bulk copy-pasted participants (plain lines, numbered, comma, and Excel tab-separated)", () => {
    const raw = [
      "Nama Peserta\tDepartment",
      "1. Ahmad Sutiawan\tDepartemen IT",
      "2) Budi Santoso, Operasional",
      "- Citra Lestari | Finance",
      "Dewi Anggraini",
    ].join("\n");

    const parsed = parseBulkParticipants(raw);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({ name: "Ahmad Sutiawan", department: "Departemen IT" });
    expect(parsed[1]).toMatchObject({ name: "Budi Santoso", department: "Operasional" });
    expect(parsed[2]).toMatchObject({ name: "Citra Lestari", department: "Finance" });
    expect(parsed[3]).toMatchObject({ name: "Dewi Anggraini", department: "" });
  });

  it("imports participants cleanly from an Excel (.xlsx) workbook buffer", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet([
      { "Nama Peserta": "Faisal", Department: "Supply Chain", Kupon: 2, Bobot: 1.5 },
      { "Nama Peserta": "Gita", Department: "Legal", Kupon: 1, Bobot: 1 },
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Peserta");
    const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const imported = parseParticipantsFromExcelBuffer(out);
    expect(imported).toHaveLength(2);
    expect(imported[0]).toMatchObject({
      name: "Faisal",
      department: "Supply Chain",
      tickets: 2,
      weight: 1.5,
    });
    expect(imported[1]).toMatchObject({ name: "Gita", department: "Legal", tickets: 1, weight: 1 });
  });

  it("smartly places Person Name as primary display name even when ID (e.g. EMP-106) is in column 1", () => {
    const raw = ["EMP-106\tYudi Latif", "EMP-107, Siti Aminah, Finance"].join("\n");
    const parsed = parseBulkParticipants(raw);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ name: "Yudi Latif", department: "EMP-106" });
    expect(parsed[1]).toMatchObject({ name: "Siti Aminah", department: "EMP-107 • Finance" });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["EMP-106", "Yudi Latif"],
      ["EMP-108", "Rina Kusuma"],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
    const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const imported = parseParticipantsFromExcelBuffer(out);
    expect(imported).toHaveLength(2);
    expect(imported[0]).toMatchObject({ name: "Yudi Latif", department: "EMP-106" });
    expect(imported[1]).toMatchObject({ name: "Rina Kusuma", department: "EMP-108" });
  });

  it("always lands the 12 o'clock pointer strictly inside the chosen winning participant across 200 consecutive spins", () => {
    const list = createDefaultParticipants();
    const segments = computeWheelSegments(list, "weight");

    let rotation = 0;
    let seed = 42;
    const deterministicRandom = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (let i = 0; i < 200; i++) {
      const { winnerIndex, winnerSegment, targetRotation } = pickWeightedSpinTarget(
        segments,
        rotation,
        deterministicRandom
      );
      expect(targetRotation).toBeGreaterThan(rotation + TWO_PI * 5);
      const landed = getSegmentAtRotation(segments, targetRotation);
      expect(landed).not.toBeNull();
      expect(landed?.index).toBe(winnerIndex);
      expect(landed?.segment.participant.id).toBe(winnerSegment.participant.id);
      rotation = targetRotation;
    }
  });
});
