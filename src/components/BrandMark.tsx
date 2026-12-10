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
  const imgHeight = size === "lg" ? "h-16" : size === "sm" ? "h-10" : "h-12";
  const textSize = size === "lg" ? "text-xl" : size === "sm" ? "text-sm" : "text-base";
  const src = logoDataUrl || "/logo-bps.png";

  return (
    <div className="inline-flex items-center gap-3.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={organization}
        className={`${imgHeight} w-auto object-contain shrink-0 select-none`}
      />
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
