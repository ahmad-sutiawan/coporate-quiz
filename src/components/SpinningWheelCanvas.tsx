"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import {
  POINTER_ANGLE,
  TWO_PI,
  WheelSegment,
  getSegmentAtRotation,
  pickWeightedSpinTarget,
} from "@/lib/wheel";
import { soundEngine } from "@/lib/sound";

export interface SpinningWheelHandle {
  spin: () => void;
}

interface SpinningWheelCanvasProps {
  segments: WheelSegment[];
  spinDurationSec: number;
  soundEnabled: boolean;
  showStockOnWheel: boolean;
  isSpinning: boolean;
  onSpinStart: () => void;
  onSpinComplete: (winnerSegment: WheelSegment) => void;
  size?: number;
}

/**
 * Custom Corporate Lux High-DPI Canvas Spinning Wheel:
 * - Crisp DPR-scaled rendering for 4K projectors & Retina displays
 * - Realistic quartic-quintic ease-out physics (fast start -> smooth dramatic deceleration)
 * - Real-time segment crossing detection triggering Web Audio mechanical peg clicks
 *   and physical pointer needle deflection
 */
export const SpinningWheelCanvas = forwardRef<SpinningWheelHandle, SpinningWheelCanvasProps>(
  function SpinningWheelCanvas(
    {
      segments,
      spinDurationSec,
      soundEnabled,
      showStockOnWheel,
      isSpinning,
      onSpinStart,
      onSpinComplete,
      size = 560,
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const rotationRef = useRef<number>(0);
    const pointerKickRef = useRef<number>(0);
    const rafRef = useRef<number | null>(null);
    const lastSegIdxRef = useRef<number>(-1);
    const [activeLabel, setActiveLabel] = useState<string>("");

    const drawWheel = useCallback(
      (rot: number, pointerKick: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const displaySize = size;
        if (canvas.width !== Math.round(displaySize * dpr)) {
          canvas.width = Math.round(displaySize * dpr);
          canvas.height = Math.round(displaySize * dpr);
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, displaySize, displaySize);

        const cx = displaySize / 2;
        const cy = displaySize / 2 + 12; // Room at top for golden pointer crown
        const outerRadius = displaySize / 2 - 28;
        const wheelRadius = outerRadius - 14;

        // 1. Ambient gold radial glow behind rim
        const halo = ctx.createRadialGradient(cx, cy, wheelRadius * 0.85, cx, cy, outerRadius + 16);
        halo.addColorStop(0, "rgba(212, 175, 55, 0.16)");
        halo.addColorStop(0.7, "rgba(212, 175, 55, 0.04)");
        halo.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy, outerRadius + 16, 0, TWO_PI);
        ctx.fill();

        // 2. Outer metallic obsidian + gold bezel
        const bezelGrad = ctx.createLinearGradient(cx - outerRadius, cy - outerRadius, cx + outerRadius, cy + outerRadius);
        bezelGrad.addColorStop(0, "#F3DC94");
        bezelGrad.addColorStop(0.28, "#C9A136");
        bezelGrad.addColorStop(0.5, "#6E5316");
        bezelGrad.addColorStop(0.75, "#E2C066");
        bezelGrad.addColorStop(1, "#8A6A22");

        ctx.beginPath();
        ctx.arc(cx, cy, outerRadius, 0, TWO_PI);
        ctx.fillStyle = bezelGrad;
        ctx.fill();

        // Inner dark obsidian channel
        ctx.beginPath();
        ctx.arc(cx, cy, outerRadius - 4, 0, TWO_PI);
        ctx.fillStyle = "#080C15";
        ctx.fill();

        // Inner thin gold ring
        ctx.beginPath();
        ctx.arc(cx, cy, wheelRadius + 2.5, 0, TWO_PI);
        ctx.strokeStyle = "rgba(243, 220, 148, 0.55)";
        ctx.lineWidth = 2;
        ctx.stroke();

        // 3. Draw Segments (rotated clockwise by `rot`)
        if (segments.length === 0) {
          ctx.beginPath();
          ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
          ctx.fillStyle = "#0F1523";
          ctx.fill();
          ctx.fillStyle = "#94A3B8";
          ctx.font = "600 16px system-ui, -apple-system, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("Tidak ada hadiah aktif", cx, cy);
        } else {
          const hit = getSegmentAtRotation(segments, rot);

          segments.forEach((seg, idx) => {
            const a0 = seg.startAngle + rot;
            const a1 = seg.endAngle + rot;
            const mid = (a0 + a1) / 2;
            const isHighlighted = hit?.index === idx;

            // Segment slice
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, wheelRadius, a0, a1);
            ctx.closePath();

            // Subtle depth radial gradient per slice
            const sliceGrad = ctx.createRadialGradient(cx, cy, wheelRadius * 0.18, cx, cy, wheelRadius);
            sliceGrad.addColorStop(0, seg.prize.color);
            sliceGrad.addColorStop(0.72, seg.prize.color);
            sliceGrad.addColorStop(1, "#090D16");
            ctx.fillStyle = sliceGrad;
            ctx.fill();

            // Slight luminous overlay on the currently pointed slice
            if (isHighlighted) {
              ctx.fillStyle = "rgba(255, 245, 200, 0.14)";
              ctx.fill();
            }

            // Crisp gold divider line
            ctx.strokeStyle = "rgba(243, 220, 148, 0.45)";
            ctx.lineWidth = 1.6;
            ctx.stroke();

            // Segment text label along radius
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(mid);

            const arcHeightAtMid = seg.sweepAngle * wheelRadius * 0.64;
            const fontSize = Math.max(10.5, Math.min(16, arcHeightAtMid * 0.42, displaySize * 0.029));
            ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
            ctx.textAlign = "right";
            ctx.textBaseline = "middle";

            // Truncate label gracefully to fit radius
            const maxTextWidth = wheelRadius * 0.64;
            let label = seg.prize.name;
            while (label.length > 4 && ctx.measureText(label).width > maxTextWidth) {
              label = label.slice(0, -1);
            }
            if (label !== seg.prize.name) {
              label = label.trimEnd() + "…";
            }

            // Text shadow for maximum contrast
            ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
            ctx.shadowBlur = 5;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = 1;
            ctx.fillStyle = "#FFFFFF";
            ctx.fillText(label, wheelRadius - 20, showStockOnWheel && arcHeightAtMid > 28 ? -6 : 0);

            // Optional subtle stock subtitle
            if (showStockOnWheel && arcHeightAtMid > 28) {
              ctx.font = `600 ${Math.max(9, fontSize * 0.66)}px ui-monospace, monospace`;
              ctx.fillStyle = "rgba(243, 220, 148, 0.92)";
              ctx.fillText(`Stok: ${seg.prize.stock}`, wheelRadius - 20, fontSize * 0.66);
            }

            ctx.restore();
          });

          // 4. Metallic gold divider pins around outer rim
          segments.forEach((seg) => {
            const pinAngle = seg.startAngle + rot;
            const px = cx + Math.cos(pinAngle) * (wheelRadius + 5.5);
            const py = cy + Math.sin(pinAngle) * (wheelRadius + 5.5);

            ctx.beginPath();
            ctx.arc(px, py, 3.6, 0, TWO_PI);
            ctx.fillStyle = "#F7E6AD";
            ctx.fill();
            ctx.strokeStyle = "#5A4110";
            ctx.lineWidth = 1;
            ctx.stroke();
          });
        }

        // 5. Center Luxury Hub
        const hubR = Math.max(38, displaySize * 0.088);
        const hubShadow = ctx.createRadialGradient(cx, cy, hubR * 0.4, cx, cy, hubR + 12);
        hubShadow.addColorStop(0, "rgba(0,0,0,0.7)");
        hubShadow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = hubShadow;
        ctx.beginPath();
        ctx.arc(cx, cy, hubR + 12, 0, TWO_PI);
        ctx.fill();

        // Outer gold hub ring
        const hubGold = ctx.createLinearGradient(cx - hubR, cy - hubR, cx + hubR, cy + hubR);
        hubGold.addColorStop(0, "#FFF0B8");
        hubGold.addColorStop(0.45, "#D4AF37");
        hubGold.addColorStop(1, "#7B5B17");
        ctx.beginPath();
        ctx.arc(cx, cy, hubR, 0, TWO_PI);
        ctx.fillStyle = hubGold;
        ctx.fill();

        // Inner obsidian hub core
        ctx.beginPath();
        ctx.arc(cx, cy, hubR - 5, 0, TWO_PI);
        ctx.fillStyle = "#0B101B";
        ctx.fill();

        ctx.fillStyle = "#F3DC94";
        ctx.font = `800 ${Math.max(11, hubR * 0.27)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(isSpinning ? "•••" : "PUTAR", cx, cy);

        // 6. Top Golden Pointer Needle (at 12 o'clock) with spring deflection
        ctx.save();
        const pivotX = cx;
        const pivotY = cy - outerRadius - 6;
        ctx.translate(pivotX, pivotY);
        ctx.rotate(-pointerKick * 0.32); // Slight counterclockwise kick when peg passes clockwise

        // Pointer shadow
        ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 4;

        // Diamond-crest golden arrow
        const pGrad = ctx.createLinearGradient(-16, 0, 16, 40);
        pGrad.addColorStop(0, "#FFF3C4");
        pGrad.addColorStop(0.5, "#D4AF37");
        pGrad.addColorStop(1, "#8A6619");

        ctx.beginPath();
        ctx.moveTo(0, 40); // Sharp tip pointing straight down onto wheel
        ctx.lineTo(-15, 6);
        ctx.arc(0, 4, 15, Math.PI, 0, false);
        ctx.closePath();
        ctx.fillStyle = pGrad;
        ctx.fill();
        ctx.strokeStyle = "#FFF5D1";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Center jewel dot on pointer
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(0, 7, 4.5, 0, TWO_PI);
        ctx.fillStyle = "#090D16";
        ctx.fill();
        ctx.strokeStyle = "#F3DC94";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.restore();
        ctx.restore();
      },
      [segments, size, showStockOnWheel, isSpinning]
    );

    // Redraw whenever segments or display options change while idle
    useEffect(() => {
      drawWheel(rotationRef.current, 0);
      const hit = getSegmentAtRotation(segments, rotationRef.current);
      setActiveLabel(hit?.segment.prize.name ?? "");
      lastSegIdxRef.current = hit?.index ?? -1;
    }, [drawWheel, segments]);

    // Clean up animation on unmount
    useEffect(() => {
      return () => {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      };
    }, []);

    const spin = useCallback(() => {
      if (isSpinning || segments.length === 0) return;

      // Unlock Web Audio inside user gesture
      if (soundEnabled) {
        soundEngine.unlock().catch(() => {});
      }

      const startRotation = rotationRef.current;
      const { winnerSegment, targetRotation } = pickWeightedSpinTarget(segments, startRotation);
      const totalDelta = targetRotation - startRotation;
      const durationMs = Math.max(3000, Math.min(12000, spinDurationSec * 1000));
      const startTime = performance.now();

      onSpinStart();

      const animate = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);

        // Smooth quartic-quintic ease-out: rapid launch, dramatic suspenseful slow-down
        const eased = 1 - Math.pow(1 - t, 4.2);
        const currentRot = startRotation + totalDelta * eased;
        rotationRef.current = currentRot;

        // Instantaneous normalized angular velocity (1 at start -> 0 at finish)
        const speedRatio = Math.pow(1 - t, 3.2);

        // Decay pointer deflection smoothly
        pointerKickRef.current *= 0.8;

        // Detect segment boundary crossing under top pointer
        const hit = getSegmentAtRotation(segments, currentRot);
        if (hit && hit.index !== lastSegIdxRef.current) {
          lastSegIdxRef.current = hit.index;
          setActiveLabel(hit.segment.prize.name);
          pointerKickRef.current = Math.min(1, 0.45 + speedRatio * 0.55);
          if (soundEnabled) {
            soundEngine.wheelTick(speedRatio);
          }
        }

        drawWheel(currentRot, pointerKickRef.current);

        if (t < 1) {
          rafRef.current = requestAnimationFrame(animate);
        } else {
          // Final crisp settle at exact targetRotation
          rotationRef.current = targetRotation;
          pointerKickRef.current = 0;
          drawWheel(targetRotation, 0);
          setActiveLabel(winnerSegment.prize.name);
          rafRef.current = null;
          onSpinComplete(winnerSegment);
        }
      };

      rafRef.current = requestAnimationFrame(animate);
    }, [isSpinning, segments, spinDurationSec, soundEnabled, onSpinStart, onSpinComplete, drawWheel]);

    useImperativeHandle(ref, () => ({ spin }), [spin]);

    return (
      <div className="relative flex flex-col items-center justify-center select-none">
        <div
          className="relative cursor-pointer group"
          style={{ width: size, height: size, maxWidth: "92vw", maxHeight: "92vw" }}
          onClick={() => {
            if (!isSpinning && segments.length > 0) spin();
          }}
          title={isSpinning ? "Roda sedang berputar..." : "Klik roda atau tekan Space untuk memutar"}
        >
          <canvas
            ref={canvasRef}
            style={{ width: "100%", height: "100%" }}
            className="block drop-shadow-[0_24px_60px_rgba(0,0,0,0.75)]"
          />
        </div>

        {/* Live pointer ticker badge beneath wheel */}
        <div className="mt-3 min-h-[34px] flex items-center justify-center">
          {activeLabel && (
            <div className="px-4 py-1.5 rounded-sm bg-[#0D1322]/90 border border-[#D4AF37]/35 text-xs font-mono-num tracking-wide text-[#F3DC94] shadow-lg">
              {isSpinning ? "⚡ " : "🎯 "}
              {activeLabel}
            </div>
          )}
        </div>
      </div>
    );
  }
);

// Re-export POINTER_ANGLE for convenience if needed
export { POINTER_ANGLE };
