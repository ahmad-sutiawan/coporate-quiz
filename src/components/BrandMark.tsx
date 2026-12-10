"use client";

interface BrandMarkProps {
  logoDataUrl?: string;
  organization?: string;
  size?: "sm" | "md" | "lg";
}

export function BrandMark({ logoDataUrl, organization = "BPS QUIZ", size = "md" }: BrandMarkProps) {
  const dim = size === "lg" ? "h-12 w-12" : size === "sm" ? "h-8 w-8" : "h-10 w-10";
  const textSize = size === "lg" ? "text-xl" : size === "sm" ? "text-sm" : "text-base";

  return (
    <div className="inline-flex items-center gap-3">
      {logoDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoDataUrl}
          alt={organization}
          className={`${dim} rounded-xl object-contain bg-white/5 p-1 border border-[var(--border-hairline)]`}
        />
      ) : (
        <div
          className={`${dim} rounded-xl lux-gold-gradient flex items-center justify-center shadow-lg shadow-[#D4AF37]/20`}
        >
          <svg viewBox="0 0 24 24" className="w-5 h-5 text-[#090B10]" fill="none" stroke="currentColor" strokeWidth="2.4">
            <path d="M12 2L3 7v10l9 5 9-5V7l-9-5z" strokeLinejoin="round" />
            <path d="M9.5 12.2l1.8 1.8 3.6-3.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      )}
      <div className="flex flex-col leading-tight">
        <span className={`font-display font-bold tracking-tight ${textSize}`}>{organization}</span>
        <span className="text-[10px] uppercase tracking-[0.22em] text-[var(--accent-gold)] font-semibold">
          Enterprise Realtime Quiz
        </span>
      </div>
    </div>
  );
}
