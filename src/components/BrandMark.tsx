"use client";

interface BrandMarkProps {
  logoDataUrl?: string;
  organization?: string;
  subtitle?: string;
  size?: "sm" | "md" | "lg";
}

export function BrandMark({
  logoDataUrl,
  organization = "BPS QUIZ",
  subtitle = "Executive Realtime Platform",
  size = "md",
}: BrandMarkProps) {
  const dim = size === "lg" ? "h-12 w-12" : size === "sm" ? "h-8 w-8" : "h-10 w-10";
  const textSize = size === "lg" ? "text-xl" : size === "sm" ? "text-sm" : "text-base";
  const src = logoDataUrl || "/logo-bps.png";

  return (
    <div className="inline-flex items-center gap-3">
      <div
        className={`${dim} rounded-md bg-white/[0.05] p-1 border border-[var(--border-hairline)] flex items-center justify-center shadow-[0_8px_24px_-10px_rgba(212,175,55,0.45)] shrink-0`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={organization}
          className="w-full h-full object-contain"
        />
      </div>
      <div className="flex flex-col leading-tight">
        <span className={`font-display font-bold tracking-[0.06em] uppercase ${textSize}`}>
          {organization}
        </span>
        <span className="text-[9.5px] uppercase tracking-[0.26em] text-[var(--accent-gold)] font-semibold">
          {subtitle}
        </span>
      </div>
    </div>
  );
}
