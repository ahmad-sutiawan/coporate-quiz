import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  DEFAULT_WHEEL_SETTINGS,
  TWO_PI,
  WheelParticipant,
  WheelTemplate,
  computeWheelSegments,
  createDefaultParticipants,
  createServerSpinPlan,
  getEligibleParticipants,
  getSegmentAtRotation,
  parseBulkParticipants,
  parseParticipantsFromExcelBuffer,
  pickWeightedSpinTarget,
} from "@/lib/wheel";
import { MemoryStoreAdapter } from "@/lib/store/memory-adapter";
import { SqliteStoreAdapter } from "@/lib/store/sqlite-adapter";

describe("Spinning Wheel Participant Engine (4 Variables: Nama, ID, Bagian, PT)", () => {
  it("filters out disabled and zero-ticket participants when autoRemoveWinner is enabled", () => {
    const list: WheelParticipant[] = [
      { id: "1", name: "Ahmad", employeeId: "EMP-1", department: "IT", company: "PT BPS", color: "#C89D28", tickets: 1, initialTickets: 1, weight: 1, enabled: true },
      { id: "2", name: "Budi", employeeId: "EMP-2", department: "Ops", company: "PT BPS", color: "#1A3A6E", tickets: 0, initialTickets: 1, weight: 1, enabled: true },
      { id: "3", name: "Citra", employeeId: "EMP-3", department: "HR", company: "PT BPS", color: "#0F6B54", tickets: 2, initialTickets: 2, weight: 1, enabled: false },
    ];

    expect(getEligibleParticipants(list, true).map((p) => p.id)).toEqual(["1"]);
    expect(getEligibleParticipants(list, false).map((p) => p.id)).toEqual(["1", "2"]);
  });

  it("computes proportional segments summing exactly to 2π in weight and tickets modes", () => {
    const list: WheelParticipant[] = [
      { id: "a", name: "A", employeeId: "", department: "", company: "", color: "#111", tickets: 1, initialTickets: 1, weight: 1, enabled: true },
      { id: "b", name: "B", employeeId: "", department: "", company: "", color: "#222", tickets: 9, initialTickets: 9, weight: 3, enabled: true },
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

  it("parses bulk copy-pasted 4-variable participants in both (Nama, ID, Bagian, PT) and (ID, Nama, Bagian, PT) order", () => {
    const raw = [
      "Nama\tID\tBagian\tPT",
      "1. Ahmad Sutiawan\tEMP-101\tDepartemen IT\tPT BPS",
      "EMP-106\tYudi Latif\tOperasional\tPT Baja Perkasa",
      "2) Siti Aminah, EMP-107, Finance, PT Sentosa",
      "Dewi Anggraini",
    ].join("\n");

    const parsed = parseBulkParticipants(raw);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({
      name: "Ahmad Sutiawan",
      employeeId: "EMP-101",
      department: "Departemen IT",
      company: "PT BPS",
    });
    expect(parsed[1]).toMatchObject({
      name: "Yudi Latif",
      employeeId: "EMP-106",
      department: "Operasional",
      company: "PT Baja Perkasa",
    });
    expect(parsed[2]).toMatchObject({
      name: "Siti Aminah",
      employeeId: "EMP-107",
      department: "Finance",
      company: "PT Sentosa",
    });
    expect(parsed[3]).toMatchObject({
      name: "Dewi Anggraini",
      employeeId: "",
      department: "",
      company: "",
    });
  });

  it("imports 4-variable participants (Nama, ID, Bagian, PT) cleanly from Excel (.xlsx) with or without headers", () => {
    const wb1 = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet([
      { Nama: "Faisal", ID: "EMP-201", Bagian: "Supply Chain", PT: "PT BPS" },
      { Nama: "Gita", ID: "EMP-202", Bagian: "Legal", PT: "PT Sentosa" },
    ]);
    XLSX.utils.book_append_sheet(wb1, ws1, "Peserta");
    const out1 = XLSX.write(wb1, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const imported1 = parseParticipantsFromExcelBuffer(out1);
    expect(imported1).toHaveLength(2);
    expect(imported1[0]).toMatchObject({
      name: "Faisal",
      employeeId: "EMP-201",
      department: "Supply Chain",
      company: "PT BPS",
    });

    // Without headers, ID in Col 1
    const wb2 = XLSX.utils.book_new();
    const ws2 = XLSX.utils.aoa_to_sheet([
      ["EMP-106", "Yudi Latif", "Operasional", "PT BPS"],
      ["EMP-108", "Rina Kusuma", "Finance", "PT Sentosa"],
    ]);
    XLSX.utils.book_append_sheet(wb2, ws2, "Sheet1");
    const out2 = XLSX.write(wb2, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const imported2 = parseParticipantsFromExcelBuffer(out2);
    expect(imported2).toHaveLength(2);
    expect(imported2[0]).toMatchObject({
      name: "Yudi Latif",
      employeeId: "EMP-106",
      department: "Operasional",
      company: "PT BPS",
    });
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
      expect(targetRotation).toBeGreaterThan(rotation + TWO_PI * 30);
      const landed = getSegmentAtRotation(segments, targetRotation);
      expect(landed).not.toBeNull();
      expect(landed?.index).toBe(winnerIndex);
      expect(landed?.segment.participant.id).toBe(winnerSegment.participant.id);
      rotation = targetRotation;
    }
  });

  it("creates deterministic server spin plans whose targetRotation lands strictly on winnerSnapshot", () => {
    const list = createDefaultParticipants();
    const segments = computeWheelSegments(list, "weight");
    const plan = createServerSpinPlan(list, DEFAULT_WHEEL_SETTINGS, 0.75, 1_700_000_000_000);

    expect(plan.startedAt).toBe(1_700_000_000_250);
    expect(plan.durationMs).toBeGreaterThanOrEqual(7000);
    expect(plan.durationMs).toBeLessThanOrEqual(28000);
    expect(plan.easePower).toBeGreaterThanOrEqual(4.15);
    expect(plan.easePower).toBeLessThanOrEqual(4.85);

    const landed = getSegmentAtRotation(segments, plan.targetRotation);
    expect(landed).not.toBeNull();
    expect(landed?.segment.participant.id).toBe(plan.winnerParticipantId);
    expect(landed?.segment.participant.name).toBe(plan.winnerSnapshot.name);
  });

  it("persists live wheel state and templates across MemoryStoreAdapter and SqliteStoreAdapter", async () => {
    const adapters = [new MemoryStoreAdapter(), new SqliteStoreAdapter(":memory:")];

    for (const store of adapters) {
      const initial = await store.getWheelLiveState();
      expect(initial.stageKey.length).toBeGreaterThanOrEqual(16);
      expect(initial.participants.length).toBeGreaterThan(0);

      const savedLive = await store.saveWheelLiveState({
        ...initial,
        eventTitle: "Townhall Doorprize 2026",
        version: initial.version + 1,
      });
      const reloadedLive = await store.getWheelLiveState();
      expect(reloadedLive.eventTitle).toBe("Townhall Doorprize 2026");
      expect(reloadedLive.stageKey).toBe(savedLive.stageKey);

      const tpl: WheelTemplate = {
        id: "tpl-karyawan-2026",
        name: "Karyawan BPS 2026",
        description: "Daftar karyawan aktif seluruh divisi",
        eventTitle: "Doorprize Tahunan BPS",
        participants: createDefaultParticipants(),
        settings: { ...DEFAULT_WHEEL_SETTINGS },
        history: [],
        createdBy: "admin",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await store.saveWheelTemplate(tpl);

      const list = await store.listWheelTemplates();
      expect(list).toHaveLength(1);
      expect(list[0].name).toBe("Karyawan BPS 2026");
      expect(list[0].participantCount).toBe(8);

      const fetched = await store.getWheelTemplate(tpl.id);
      expect(fetched?.participants).toHaveLength(8);

      const del = await store.deleteWheelTemplate(tpl.id);
      expect(del.ok).toBe(true);
      expect(await store.listWheelTemplates()).toHaveLength(0);
    }
  });
});
