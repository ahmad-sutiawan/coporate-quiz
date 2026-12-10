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
      className={`relative rounded-md overflow-hidden ${
        variant === "gold" ? "lux-card-gold" : "lux-card"
      } ${className}`}
      {...rest}
    >
      {/* Top metallic hairline accent */}
      {variant === "gold" && (
        <div className="absolute top-0 inset-x-0 h-[1.5px] lux-gold-gradient opacity-90 pointer-events-none" />
      )}

      {/* Cursor spotlight sheen */}
      {spotlight && pos.active && (
        <div
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            background: `radial-gradient(420px circle at ${pos.x}% ${pos.y}%, rgba(212, 175, 55, 0.09), transparent 60%)`,
          }}
        />
      )}

      {/* Architectural precision corner ticks */}
      {corners && (
        <>
          <span className="pointer-events-none absolute top-0 left-0 w-3 h-3 border-t-[1.5px] border-l-[1.5px] border-[#D4AF37]/70" />
          <span className="pointer-events-none absolute top-0 right-0 w-3 h-3 border-t-[1.5px] border-r-[1.5px] border-[#D4AF37]/70" />
          <span className="pointer-events-none absolute bottom-0 left-0 w-3 h-3 border-b-[1.5px] border-l-[1.5px] border-[#D4AF37]/70" />
          <span className="pointer-events-none absolute bottom-0 right-0 w-3 h-3 border-b-[1.5px] border-r-[1.5px] border-[#D4AF37]/70" />
        </>
      )}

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
      ? "lux-gold-gradient lux-sheen text-[#06080D] font-display font-bold shadow-[0_10px_30px_-10px_rgba(212,175,55,0.45)]"
      : variant === "danger"
        ? "border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 font-semibold"
        : variant === "ghost"
          ? "bg-white/[0.06] hover:bg-white/[0.12] text-[var(--text-primary)] font-semibold"
          : "border border-[var(--border-hairline)] hover:border-[#D4AF37] bg-white/[0.02] hover:bg-[#D4AF37]/[0.07] text-[var(--text-primary)] font-semibold";

  return (
    <motion.button
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.985 }}
      transition={{ type: "spring", stiffness: 420, damping: 28 }}
      className={`relative overflow-hidden rounded-md inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${styles} ${className}`}
      {...rest}
    >
      {children}
    </motion.button>
  );
}
