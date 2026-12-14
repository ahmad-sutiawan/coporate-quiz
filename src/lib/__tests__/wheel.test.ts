import { describe, expect, it } from "vitest";
import {
  TWO_PI,
  WheelPrize,
  computeWheelSegments,
  createDefaultPrizes,
  getEligiblePrizes,
  getSegmentAtRotation,
  pickWeightedSpinTarget,
} from "@/lib/wheel";

describe("Spinning Wheel Engine", () => {
  it("filters out disabled and zero-stock prizes when autoDisableWhenEmpty is enabled", () => {
    const prizes: WheelPrize[] = [
      { id: "1", name: "Grand", color: "#C89D28", stock: 1, initialStock: 1, weight: 1, enabled: true },
      { id: "2", name: "Empty", color: "#1A3A6E", stock: 0, initialStock: 2, weight: 2, enabled: true },
      { id: "3", name: "Disabled", color: "#0F6B54", stock: 5, initialStock: 5, weight: 3, enabled: false },
    ];

    expect(getEligiblePrizes(prizes, true).map((p) => p.id)).toEqual(["1"]);
    expect(getEligiblePrizes(prizes, false).map((p) => p.id)).toEqual(["1", "2"]);
  });

  it("computes proportional segments summing exactly to 2π in both weight and stock modes", () => {
    const prizes: WheelPrize[] = [
      { id: "a", name: "A", color: "#111", stock: 1, initialStock: 1, weight: 1, enabled: true },
      { id: "b", name: "B", color: "#222", stock: 9, initialStock: 9, weight: 3, enabled: true },
    ];

    const byWeight = computeWheelSegments(prizes, "weight");
    expect(byWeight).toHaveLength(2);
    expect(byWeight[0].probability).toBeCloseTo(0.25, 6);
    expect(byWeight[1].probability).toBeCloseTo(0.75, 6);
    expect(byWeight[1].endAngle).toBeCloseTo(TWO_PI, 8);

    const byStock = computeWheelSegments(prizes, "stock");
    expect(byStock[0].probability).toBeCloseTo(0.1, 6);
    expect(byStock[1].probability).toBeCloseTo(0.9, 6);
    expect(byStock[1].endAngle).toBeCloseTo(TWO_PI, 8);
  });

  it("always lands the 12 o'clock pointer strictly inside the chosen winning segment across 200 consecutive spins", () => {
    const prizes = createDefaultPrizes();
    const segments = computeWheelSegments(prizes, "weight");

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
      expect(landed?.segment.prize.id).toBe(winnerSegment.prize.id);
      rotation = targetRotation;
    }
  });
});
