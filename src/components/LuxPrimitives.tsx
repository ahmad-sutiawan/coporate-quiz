"use client";

import { useRef, useState } from "react";
import { motion, type HTMLMotionProps } from "framer-motion";

interface LuxCardProps extends HTMLMotionProps<"div"> {
  variant?: "default" | "gold";
  corners?: boolean;
  spotlight?: boolean;
  children: React.ReactNode;
}

/**
 * Architectural Corporate Lux Card:
 * - Precision sharp-crisp corners (rounded-md / 6px)
 * - Optional corner L-bracket accents
 * - Subtle interactive mouse-tracking champagne spotlight
 */
export function LuxCard({
  variant = "default",
  corners = false,
  spotlight = true,
  className = "",
  children,
  ...rest
}: LuxCardProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ x: 50, y: 50, active: false });

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!spotlight || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    setPos({
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
      active: true,
    });
  };

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={() => setPos((p) => ({ ...p, active: false }))}
      className={`relative rounded-xl overflow-hidden ${
        variant === "gold" ? "lux-card-gold" : "lux-card"
      } ${className}`}
      {...rest}
    >
      {/* Subtle top hairline accent for focal cards */}
      {variant === "gold" && (
        <div className="absolute top-0 inset-x-0 h-[1px] bg-gradient-to-r from-transparent via-[#C8A24A]/70 to-transparent pointer-events-none" />
      )}

      {/* Whisper-subtle cursor sheen */}
      {spotlight && pos.active && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            background: `radial-gradient(380px circle at ${pos.x}% ${pos.y}%, rgba(200, 162, 74, 0.045), transparent 65%)`,
          }}
        />
      )}

      {/* Keep corners prop supported without sci-fi L-bracket clutter */}
      {corners ? null : null}

      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

interface LuxButtonProps extends HTMLMotionProps<"button"> {
  variant?: "gold" | "outline" | "ghost" | "danger";
  children: React.ReactNode;
}

export function LuxButton({
  variant = "gold",
  className = "",
  children,
  ...rest
}: LuxButtonProps) {
  const styles =
    variant === "gold"
      ? "lux-gold-gradient text-[#0B0F17] font-display font-semibold shadow-[0_6px_20px_-6px_rgba(200,162,74,0.35)] hover:brightness-105"
      : variant === "danger"
        ? "border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 font-medium"
        : variant === "ghost"
          ? "bg-white/[0.06] hover:bg-white/[0.11] text-[var(--text-primary)] font-medium"
          : "border border-[var(--border-hairline)] hover:border-[#C8A24A]/70 bg-white/[0.02] hover:bg-white/[0.05] text-[var(--text-primary)] font-medium";

  return (
    <motion.button
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.99 }}
      transition={{ duration: 0.16 }}
      className={`relative overflow-hidden rounded-lg inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${styles} ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
