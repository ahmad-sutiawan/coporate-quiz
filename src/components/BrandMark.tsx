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

  return (
    <div className="inline-flex items-center gap-3">
      {logoDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoDataUrl}
          alt={organization}
          className={`${dim} rounded-md object-contain bg-white/[0.04] p-1 border border-[var(--border-hairline)]`}
        />
      ) : (
        <div
          className={`${dim} rounded-md lux-gold-gradient flex items-center justify-center shadow-[0_8px_24px_-8px_rgba(212,175,55,0.5)] relative`}
        >
          <span className="absolute inset-[2px] border border-[#06080D]/25 rounded-[4px]" />
          <svg
            viewBox="0 0 24 24"
            className="w-5 h-5 text-[#06080D]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
          >
            <path d="M12 2L3.5 7v10L12 22l8.5-5V7L12 2z" strokeLinejoin="round" />
            <path d="M9.2 12.3l2 2 3.8-4.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      )}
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
