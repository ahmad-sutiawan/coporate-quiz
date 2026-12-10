"use client";

import { useEffect, useRef } from "react";
import type { QuizTheme } from "@/types/quiz";

interface DynamicLuxBackgroundProps {
  theme?: QuizTheme;
  intensity?: "subtle" | "stage";
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
}

/**
 * 60fps HTML5 Canvas dynamic ambient motion backdrop:
 * - Flowing champagne-gold & sapphire aurora silk ribbons
 * - Drifting geometric gold-dust constellation with subtle cursor parallax
 * - Architectural hairline grid overlay
 */
export function DynamicLuxBackground({
  theme = "OBSIDIAN_GOLD",
  intensity = "subtle",
}: DynamicLuxBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isLight = theme === "EXECUTIVE_IVORY";
    const isMobile = window.innerWidth < 768;
    let animId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const mouse = { x: width * 0.5, y: height * 0.35, tx: width * 0.5, ty: height * 0.35 };
    const particleCount = isMobile ? 16 : intensity === "stage" ? 68 : 44;

    const particles: Particle[] = Array.from({ length: particleCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.32,
      vy: (Math.random() - 0.5) * 0.28 - 0.08,
      radius: Math.random() * 1.8 + 0.7,
      alpha: Math.random() * 0.5 + 0.18,
      phase: Math.random() * Math.PI * 2,
    }));

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };

    const onMouseMove = (e: MouseEvent) => {
      mouse.tx = e.clientX;
      mouse.ty = e.clientY;
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("mousemove", onMouseMove, { passive: true });

    let t = 0;
    let lastFrame = 0;
    const render = (now = 0) => {
      if (document.hidden) {
        if (!reducedMotion) animId = requestAnimationFrame(render);
        return;
      }
      // Smooth 30fps cap keeps ambient motion silky while freeing GPU for 120fps scrolling
      if (now - lastFrame < 33 && lastFrame !== 0) {
        if (!reducedMotion) animId = requestAnimationFrame(render);
        return;
      }
      lastFrame = now;
      t += reducedMotion ? 0.004 : 0.014;
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;

      ctx.clearRect(0, 0, width, height);

      // 1. Dynamic flowing aurora light orbs (gold + midnight sapphire)
      const orb1X = width * (0.25 + Math.sin(t * 0.55) * 0.18) + (mouse.x - width * 0.5) * 0.08;
      const orb1Y = height * (0.22 + Math.cos(t * 0.42) * 0.14) + (mouse.y - height * 0.5) * 0.08;
      const g1 = ctx.createRadialGradient(orb1X, orb1Y, 0, orb1X, orb1Y, Math.max(width, height) * 0.52);
      if (isLight) {
        g1.addColorStop(0, "rgba(180, 138, 44, 0.14)");
        g1.addColorStop(0.5, "rgba(212, 175, 55, 0.05)");
        g1.addColorStop(1, "rgba(212, 175, 55, 0)");
      } else {
        g1.addColorStop(0, intensity === "stage" ? "rgba(212, 175, 55, 0.22)" : "rgba(212, 175, 55, 0.16)");
        g1.addColorStop(0.45, "rgba(184, 140, 36, 0.06)");
        g1.addColorStop(1, "rgba(6, 8, 13, 0)");
      }
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, width, height);

      const orb2X = width * (0.78 + Math.cos(t * 0.48) * 0.16) - (mouse.x - width * 0.5) * 0.06;
      const orb2Y = height * (0.78 + Math.sin(t * 0.52) * 0.15) - (mouse.y - height * 0.5) * 0.06;
      const g2 = ctx.createRadialGradient(orb2X, orb2Y, 0, orb2X, orb2Y, Math.max(width, height) * 0.48);
      if (isLight) {
        g2.addColorStop(0, "rgba(2, 132, 199, 0.10)");
        g2.addColorStop(1, "rgba(2, 132, 199, 0)");
      } else {
        g2.addColorStop(0, "rgba(56, 189, 248, 0.12)");
        g2.addColorStop(0.55, "rgba(30, 58, 138, 0.06)");
        g2.addColorStop(1, "rgba(6, 8, 13, 0)");
      }
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, width, height);

      // 2. Flowing silk horizon ribbons
      ctx.save();
      ctx.lineWidth = 1;
      for (let r = 0; r < 3; r++) {
        ctx.beginPath();
        const baseY = height * (0.32 + r * 0.22);
        const ribbonAlpha = isLight ? 0.11 - r * 0.025 : 0.13 - r * 0.03;
        ctx.strokeStyle = `rgba(212, 175, 55, ${ribbonAlpha})`;
        for (let x = 0; x <= width; x += 28) {
          const wave =
            Math.sin(x * 0.0028 + t * (0.7 + r * 0.18) + r * 1.4) * (28 + r * 14) +
            Math.cos(x * 0.0014 - t * 0.45) * 18;
          if (x === 0) ctx.moveTo(x, baseY + wave);
          else ctx.lineTo(x, baseY + wave);
        }
        ctx.stroke();
      }
      ctx.restore();

      // 3. Drifting gold constellation particles & precision hairlines
      const maxDist = intensity === "stage" ? 145 : 120;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!reducedMotion) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
          if (p.y < -10) p.y = height + 10;
          if (p.y > height + 10) p.y = -10;
        }

        const twinkle = 0.65 + 0.35 * Math.sin(t * 2.2 + p.phase);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = isLight
          ? `rgba(166, 124, 30, ${p.alpha * twinkle * 0.75})`
          : `rgba(243, 220, 148, ${p.alpha * twinkle})`;
        ctx.fill();

        if (!isMobile) {
          for (let j = i + 1; j < particles.length; j++) {
            const q = particles[j];
            const dx = p.x - q.x;
            const dy = p.y - q.y;
            const dist = Math.hypot(dx, dy);
            if (dist < maxDist) {
              const lineAlpha = (1 - dist / maxDist) * (isLight ? 0.1 : 0.14);
              ctx.beginPath();
              ctx.moveTo(p.x, p.y);
              ctx.lineTo(q.x, q.y);
              ctx.strokeStyle = `rgba(212, 175, 55, ${lineAlpha})`;
              ctx.lineWidth = 0.6;
              ctx.stroke();
            }
          }
        }
      }

      if (!reducedMotion) {
        animId = requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("mousemove", onMouseMove);
    };
  }, [theme, intensity]);

  return (
    <div className="fixed inset-0 -z-10 pointer-events-none overflow-hidden">
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div className="absolute inset-0 lux-grid-overlay opacity-70" />
      <div
        className="absolute inset-0"
        style={{
          background:
            theme === "EXECUTIVE_IVORY"
              ? "radial-gradient(circle at 50% 0%, transparent 30%, rgba(244,243,239,0.55) 100%)"
              : "radial-gradient(circle at 50% 0%, transparent 25%, rgba(6,8,13,0.72) 100%)",
        }}
      />
    </div>
  );
}
