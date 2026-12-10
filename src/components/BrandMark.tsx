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
  size = "md",
}: BrandMarkProps) {
  const imgHeight = size === "lg" ? "h-12" : size === "sm" ? "h-8" : "h-9";
  const textSize = size === "lg" ? "text-xl" : size === "sm" ? "text-sm" : "text-base";
  const src = logoDataUrl || "/logo-bps.png";

  return (
    <div className="inline-flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={organization}
        className={`${imgHeight} w-auto object-contain shrink-0 select-none`}
      />
      <span className={`font-display font-bold tracking-[0.06em] uppercase ${textSize}`}>
        {organization}
      </span>
    </div>
  );
}
