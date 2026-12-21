"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import {
  POINTER_ANGLE,
  TWO_PI,
  WheelActiveSpin,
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
  showTicketsOnWheel: boolean;
  isSpinning: boolean;
  onSpinStart?: () => void;
  onSpinComplete?: (winnerSegment: WheelSegment) => void;
  /** Server-synchronized spin playback (Admin + Stage dual-screen) */
  activeSpin?: WheelActiveSpin | null;
  idleRotation?: number;
  getServerNow?: () => number;
  onSyncedSpinComplete?: (spin: WheelActiveSpin) => void;
  /** When set, clicking the wheel triggers this callback (e.g. server spin API) */
  onRequestSpin?: () => void;
  /** False on Stage Screen so clicks don't accidentally spin */
  interactive?: boolean;
  size?: number;
}

/**
 * Custom Corporate Lux High-DPI Canvas Spinning Wheel:
 * - Crisp DPR-scaled rendering for 4K projectors & Retina displays
 * - Scales smoothly from 2 participants up to 200+ participants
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
      showTicketsOnWheel,
      isSpinning,
      onSpinStart,
      onSpinComplete,
      activeSpin = null,
      idleRotation,
      getServerNow,
      onSyncedSpinComplete,
      onRequestSpin,
      interactive = true,
      size = 560,
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const rotationRef = useRef<number>(idleRotation ?? 0);
    const pointerKickRef = useRef<number>(0);
    const rafRef = useRef<number | null>(null);
    const lastSegIdxRef = useRef<number>(-1);
    const lastTickTimeRef = useRef<number>(0);
    const completedSpinIdRef = useRef<string | null>(null);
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
        const cy = displaySize / 2 + 12;
        const outerRadius = displaySize / 2 - 28;
        const wheelRadius = outerRadius - 14;

        // 1. Subtle architectural elevation shadow behind wheel
        const halo = ctx.createRadialGradient(cx, cy + 4, wheelRadius * 0.9, cx, cy + 4, outerRadius + 16);
        halo.addColorStop(0, "rgba(30, 45, 69, 0.22)");
        halo.addColorStop(0.7, "rgba(30, 45, 69, 0.06)");
        halo.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cx, cy + 4, outerRadius + 16, 0, TWO_PI);
        ctx.fill();

        // 2. Outer Enterprise Navy + Brushed Gold Bezel
        ctx.beginPath();
        ctx.arc(cx, cy, outerRadius, 0, TWO_PI);
        ctx.fillStyle = "#1E2D45";
        ctx.fill();

        // Crisp brushed gold outer trim ring
        ctx.beginPath();
        ctx.arc(cx, cy, outerRadius - 2, 0, TWO_PI);
        ctx.strokeStyle = "#C99A2E";
        ctx.lineWidth = 3;
        ctx.stroke();

        // Inner crisp white separator ring
        ctx.beginPath();
        ctx.arc(cx, cy, wheelRadius + 2.5, 0, TWO_PI);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // 3. Draw Participant Segments
        if (segments.length === 0) {
          ctx.beginPath();
          ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
          ctx.fillStyle = "#F8FAFC";
          ctx.fill();
          ctx.fillStyle = "#64748B";
          ctx.font = '600 16px "IBM Plex Sans", -apple-system, sans-serif';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("Tidak ada peserta aktif", cx, cy);
        } else {
          const hit = getSegmentAtRotation(segments, rot);
          const isCrowded = segments.length > 40;
          const isUltraCrowded = segments.length > 90;

          segments.forEach((seg, idx) => {
            const a0 = seg.startAngle + rot;
            const a1 = seg.endAngle + rot;
            const mid = (a0 + a1) / 2;
            const isHighlighted = hit?.index === idx;

            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, wheelRadius, a0, a1);
            ctx.closePath();

            ctx.fillStyle = seg.participant.color;
            ctx.fill();

            if (isHighlighted) {
              ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
              ctx.fill();
            }

            ctx.strokeStyle = isCrowded ? "rgba(255, 255, 255, 0.35)" : "rgba(255, 255, 255, 0.72)";
            ctx.lineWidth = isCrowded ? 0.7 : 1.5;
            ctx.stroke();

            // Draw participant name along radius (auto-scales smoothly for large lists)
            const arcHeightAtMid = seg.sweepAngle * wheelRadius * 0.68;
            if (!isUltraCrowded || arcHeightAtMid >= 7) {
              ctx.save();
              ctx.translate(cx, cy);
              ctx.rotate(mid);

              const fontSize = Math.max(
                isCrowded ? 7.5 : 10,
                Math.min(15.5, arcHeightAtMid * 0.46, displaySize * 0.028)
              );
              ctx.font = `600 ${fontSize}px "IBM Plex Sans", -apple-system, sans-serif`;
              ctx.textAlign = "right";
              ctx.textBaseline = "middle";

              const maxTextWidth = wheelRadius * 0.66;
              let label = seg.participant.name;
              while (label.length > 3 && ctx.measureText(label).width > maxTextWidth) {
                label = label.slice(0, -1);
              }
              if (label !== seg.participant.name) {
                label = label.trimEnd() + "…";
              }

              ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
              ctx.shadowBlur = isCrowded ? 2 : 5;
              ctx.shadowOffsetX = 0;
              ctx.shadowOffsetY = 1;
              ctx.fillStyle = "#FFFFFF";
              const showSub = showTicketsOnWheel && !isCrowded && arcHeightAtMid > 28;
              ctx.fillText(label, wheelRadius - 18, showSub ? -6 : 0);

              if (showSub) {
                ctx.font = `500 ${Math.max(9, fontSize * 0.64)}px "IBM Plex Sans", -apple-system, sans-serif`;
                ctx.fillStyle = "rgba(243, 220, 148, 0.92)";
                ctx.fillText(`Kupon: ${seg.participant.tickets}`, wheelRadius - 18, fontSize * 0.66);
              }

              ctx.restore();
            }
          });

          // 4. Metallic gold divider pins around outer rim (cap density at 48 pins for clean visuals)
          const pinStep = Math.max(1, Math.ceil(segments.length / 48));
          segments.forEach((seg, idx) => {
            if (idx % pinStep !== 0) return;
            const pinAngle = seg.startAngle + rot;
            const px = cx + Math.cos(pinAngle) * (wheelRadius + 5.5);
            const py = cy + Math.sin(pinAngle) * (wheelRadius + 5.5);

            ctx.beginPath();
            ctx.arc(px, py, isCrowded ? 2.6 : 3.6, 0, TWO_PI);
            ctx.fillStyle = "#F7E6AD";
            ctx.fill();
            ctx.strokeStyle = "#5A4110";
            ctx.lineWidth = 0.9;
            ctx.stroke();
          });
        }

        // 5. Center Enterprise Navy & Gold Hub
        const hubR = Math.max(38, displaySize * 0.088);
        const hubShadow = ctx.createRadialGradient(cx, cy, hubR * 0.5, cx, cy, hubR + 10);
        hubShadow.addColorStop(0, "rgba(15, 23, 42, 0.35)");
        hubShadow.addColorStop(1, "rgba(15, 23, 42, 0)");
        ctx.fillStyle = hubShadow;
        ctx.beginPath();
        ctx.arc(cx, cy, hubR + 10, 0, TWO_PI);
        ctx.fill();

        // Crisp white outer ring + brushed gold accent
        ctx.beginPath();
        ctx.arc(cx, cy, hubR, 0, TWO_PI);
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
        ctx.strokeStyle = "#C99A2E";
        ctx.lineWidth = 3;
        ctx.stroke();

        // Inner Deep Executive Navy core
        ctx.beginPath();
        ctx.arc(cx, cy, hubR - 5, 0, TWO_PI);
        ctx.fillStyle = "#1E2D45";
        ctx.fill();

        ctx.fillStyle = "#FFFFFF";
        ctx.font = `700 ${Math.max(11, hubR * 0.27)}px "IBM Plex Sans", -apple-system, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const hubLabel = isSpinning ? "•••" : interactive ? "PUTAR" : "BPS";
        ctx.fillText(hubLabel, cx, cy);

        // 6. Top Executive Pointer Needle (at 12 o'clock) with spring deflection
        ctx.save();
        const pivotX = cx;
        const pivotY = cy - outerRadius - 6;
        ctx.translate(pivotX, pivotY);
        ctx.rotate(-pointerKick * 0.32);

        ctx.shadowColor = "rgba(15, 23, 42, 0.4)";
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 3;

        const pGrad = ctx.createLinearGradient(-16, 0, 16, 40);
        pGrad.addColorStop(0, "#E8C86B");
        pGrad.addColorStop(0.5, "#C99A2E");
        pGrad.addColorStop(1, "#9E761C");

        ctx.beginPath();
        ctx.moveTo(0, 40);
        ctx.lineTo(-15, 6);
        ctx.arc(0, 4, 15, Math.PI, 0, false);
        ctx.closePath();
        ctx.fillStyle = pGrad;
        ctx.fill();
        ctx.strokeStyle = "#1E2D45";
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.arc(0, 7, 4.5, 0, TWO_PI);
        ctx.fillStyle = "#1E2D45";
        ctx.fill();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.restore();
        ctx.restore();
      },
      [segments, size, showTicketsOnWheel, isSpinning, interactive]
    );

    // Sync idle rotation when not actively spinning
    useEffect(() => {
      if (activeSpin) return;
      if (typeof idleRotation === "number" && Number.isFinite(idleRotation)) {
        rotationRef.current = idleRotation;
      }
      drawWheel(rotationRef.current, 0);
      const hit = getSegmentAtRotation(segments, rotationRef.current);
      setActiveLabel(hit?.segment.participant.name ?? "");
      lastSegIdxRef.current = hit?.index ?? -1;
    }, [drawWheel, segments, activeSpin, idleRotation]);

    // Server-synchronized deterministic spin animation (Admin + Stage identical curve)
    useEffect(() => {
      if (!activeSpin) {
        completedSpinIdRef.current = null;
        return;
      }

      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      const nowFn = getServerNow ?? (() => Date.now());
      const totalDelta = activeSpin.targetRotation - activeSpin.startRotation;

      const animateSynced = (perfNow: number) => {
        const serverNow = nowFn();
        const elapsed = serverNow - activeSpin.startedAt;

        if (elapsed <= 0) {
          rotationRef.current = activeSpin.startRotation;
          drawWheel(activeSpin.startRotation, 0);
          rafRef.current = requestAnimationFrame(animateSynced);
          return;
        }

        const t = Math.min(1, elapsed / activeSpin.durationMs);
        const eased = 1 - Math.pow(1 - t, activeSpin.easePower);
        const currentRot = activeSpin.startRotation + totalDelta * eased;
        rotationRef.current = currentRot;

        const speedRatio = Math.pow(1 - t, activeSpin.easePower - 1);
        pointerKickRef.current *= 0.85;

        const hit = getSegmentAtRotation(segments, currentRot);
        if (hit && hit.index !== lastSegIdxRef.current) {
          lastSegIdxRef.current = hit.index;
          setActiveLabel(hit.segment.participant.name);
          pointerKickRef.current = Math.min(1, 0.45 + speedRatio * 0.55);
          if (soundEnabled && t < 1 && perfNow - lastTickTimeRef.current >= 35) {
            lastTickTimeRef.current = perfNow;
            soundEngine.wheelTick(speedRatio);
          }
        }

        if (t < 1) {
          drawWheel(currentRot, pointerKickRef.current);
          rafRef.current = requestAnimationFrame(animateSynced);
        } else {
          rotationRef.current = activeSpin.targetRotation;
          pointerKickRef.current = 0;
          drawWheel(activeSpin.targetRotation, 0);
          setActiveLabel(activeSpin.winnerSnapshot.name);
          rafRef.current = null;
          if (completedSpinIdRef.current !== activeSpin.spinId) {
            completedSpinIdRef.current = activeSpin.spinId;
            onSyncedSpinComplete?.(activeSpin);
          }
        }
      };

      rafRef.current = requestAnimationFrame(animateSynced);

      return () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }, [activeSpin, segments, soundEnabled, drawWheel, getServerNow, onSyncedSpinComplete]);

    useEffect(() => {
      return () => {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      };
    }, []);

    const spin = useCallback(() => {
      if (isSpinning || segments.length === 0) return;
      if (onRequestSpin) {
        onRequestSpin();
        return;
      }

      if (soundEnabled) {
        soundEngine.unlock().catch(() => {});
      }

      const startRotation = rotationRef.current;
      const { winnerSegment, targetRotation } = pickWeightedSpinTarget(segments, startRotation);
      const totalDelta = targetRotation - startRotation;
      // Add natural per-spin random duration & easing variance so no two spins feel constant
      const durationJitter = 0.92 + Math.random() * 0.24; // 92%..116% of configured duration
      const durationMs = Math.max(7000, Math.min(28000, spinDurationSec * 1000 * durationJitter));
      const easePower = 4.15 + Math.random() * 0.7; // 4.15..4.85: long slow-motion crawl passing many names
      const startTime = performance.now();

      onSpinStart?.();

      const animate = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / durationMs);

        // Dramatic slow-motion deceleration passing many names before final stop
        const eased = 1 - Math.pow(1 - t, easePower);
        const currentRot = startRotation + totalDelta * eased;
        rotationRef.current = currentRot;

        const speedRatio = Math.pow(1 - t, easePower - 1);
        pointerKickRef.current *= 0.85;

        const hit = getSegmentAtRotation(segments, currentRot);
        if (hit && hit.index !== lastSegIdxRef.current) {
          lastSegIdxRef.current = hit.index;
          setActiveLabel(hit.segment.participant.name);
          pointerKickRef.current = Math.min(1, 0.45 + speedRatio * 0.55);
          // Throttle audio click to max ~28 clicks/sec for ultra-dense participant wheels
          if (soundEnabled && now - lastTickTimeRef.current >= 35) {
            lastTickTimeRef.current = now;
            soundEngine.wheelTick(speedRatio);
          }
        }

        drawWheel(currentRot, pointerKickRef.current);

        if (t < 1) {
          rafRef.current = requestAnimationFrame(animate);
        } else {
          rotationRef.current = targetRotation;
          pointerKickRef.current = 0;
          drawWheel(targetRotation, 0);
          setActiveLabel(winnerSegment.participant.name);
          rafRef.current = null;
          onSpinComplete?.(winnerSegment);
        }
      };

      rafRef.current = requestAnimationFrame(animate);
    }, [isSpinning, segments, spinDurationSec, soundEnabled, onSpinStart, onSpinComplete, onRequestSpin, drawWheel]);

    useImperativeHandle(ref, () => ({ spin }), [spin]);

    return (
      <div className="relative flex flex-col items-center justify-center select-none">
        <div
          className={`relative ${interactive ? "cursor-pointer group" : "cursor-default"}`}
          style={{ width: size, height: size, maxWidth: "min(92vw, 72vh)", maxHeight: "min(92vw, 72vh)" }}
          onClick={() => {
            if (interactive && !isSpinning && segments.length > 0) spin();
          }}
          title={
            !interactive
              ? undefined
              : isSpinning
                ? "Roda sedang berputar..."
                : "Klik roda atau tekan Space untuk memutar"
          }
        >
          <canvas
            ref={canvasRef}
            style={{ width: "100%", height: "100%" }}
            className="block"
          />
        </div>

        {/* Live pointer ticker badge beneath wheel */}
        <div className="mt-3 min-h-[42px] flex items-center justify-center">
          {activeLabel && (
            <div className="px-5 py-2 rounded-full bg-[#111318] text-white text-sm sm:text-base font-semibold tracking-tight shadow-[0_8px_24px_rgba(17,19,24,0.16)] max-w-[85vw] truncate flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#C8A24A] shrink-0" />
              <span className="truncate">{activeLabel}</span>
            </div>
          )}
        </div>
      </div>
    );
  }
);

export { POINTER_ANGLE };
