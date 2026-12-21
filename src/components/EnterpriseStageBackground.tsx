"use client";

/**
 * Crisp 4K-ready Corporate Enterprise Vector Background for the Stage Screen.
 * Pure inline SVG (zero network latency, razor-sharp on any projector / LED wall):
 * - Architectural diagonal navy & brushed-gold geometric facets framing left & right edges
 * - Subtle precision dot-grid matrix
 * - Concentric orbital vector rings & radial degree ticks centered behind the wheel
 * - Executive corner registration marks
 */
export function EnterpriseStageBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Base refined executive pearl-slate gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 85% 70% at 50% 45%, #FFFFFF 0%, #F1F4F9 52%, #E3E9F2 100%)",
        }}
      />

      {/* Full-viewport crisp vector layer */}
      <svg
        className="absolute inset-0 w-full h-full"
        viewBox="0 0 1920 1080"
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Subtle architectural dot-grid pattern */}
          <pattern
            id="bps-ent-dots"
            width="36"
            height="36"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1.5" cy="1.5" r="1.15" fill="#1E2D45" fillOpacity="0.09" />
          </pattern>

          {/* Brushed Gold linear gradient */}
          <linearGradient id="bps-gold-line" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#E6C76E" stopOpacity="0.65" />
            <stop offset="50%" stopColor="#C99A2E" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#9A7218" stopOpacity="0.2" />
          </linearGradient>

          {/* Executive Navy facet gradient (Left) */}
          <linearGradient id="bps-navy-left" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1E2D45" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#1E2D45" stopOpacity="0.02" />
          </linearGradient>

          {/* Executive Navy facet gradient (Right) */}
          <linearGradient id="bps-navy-right" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1E2D45" stopOpacity="0.15" />
            <stop offset="100%" stopColor="#1D6FA5" stopOpacity="0.03" />
          </linearGradient>

          {/* Soft golden spotlight behind center wheel */}
          <radialGradient id="bps-center-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#C99A2E" stopOpacity="0.12" />
            <stop offset="55%" stopColor="#1D6FA5" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#1E2D45" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* 1. Precision architectural dot grid */}
        <rect width="1920" height="1080" fill="url(#bps-ent-dots)" />

        {/* 2. Soft center spotlight halo */}
        <circle cx="960" cy="560" r="540" fill="url(#bps-center-glow)" />

        {/* 3. Left Architectural Geometric Facets */}
        <g>
          <polygon points="0,0 440,0 190,1080 0,1080" fill="url(#bps-navy-left)" />
          <polygon points="0,0 260,0 0,680" fill="#1E2D45" fillOpacity="0.07" />
          <polygon points="0,680 310,1080 0,1080" fill="#1D6FA5" fillOpacity="0.06" />
          {/* Precision diagonal vector hairlines */}
          <line
            x1="440"
            y1="0"
            x2="190"
            y2="1080"
            stroke="url(#bps-gold-line)"
            strokeWidth="1.5"
          />
          <line
            x1="485"
            y1="0"
            x2="235"
            y2="1080"
            stroke="#1E2D45"
            strokeOpacity="0.09"
            strokeWidth="1"
          />
          <line
            x1="0"
            y1="680"
            x2="310"
            y2="1080"
            stroke="#C99A2E"
            strokeOpacity="0.28"
            strokeWidth="1.2"
          />
        </g>

        {/* 4. Right Architectural Geometric Facets */}
        <g>
          <polygon points="1920,0 1480,0 1730,1080 1920,1080" fill="url(#bps-navy-right)" />
          <polygon points="1920,0 1660,0 1920,640" fill="#1E2D45" fillOpacity="0.07" />
          <polygon points="1920,640 1610,1080 1920,1080" fill="#C99A2E" fillOpacity="0.07" />
          <line
            x1="1480"
            y1="0"
            x2="1730"
            y2="1080"
            stroke="url(#bps-gold-line)"
            strokeWidth="1.5"
          />
          <line
            x1="1435"
            y1="0"
            x2="1685"
            y2="1080"
            stroke="#1E2D45"
            strokeOpacity="0.09"
            strokeWidth="1"
          />
          <line
            x1="1920"
            y1="640"
            x2="1610"
            y2="1080"
            stroke="#C99A2E"
            strokeOpacity="0.28"
            strokeWidth="1.2"
          />
        </g>

        {/* 5. Concentric Executive Orbital Rings centered behind stage */}
        <g fill="none" transform="translate(960 560)">
          <circle r="440" stroke="#1E2D45" strokeOpacity="0.08" strokeWidth="1" />
          <circle
            r="510"
            stroke="#C99A2E"
            strokeOpacity="0.24"
            strokeWidth="1.2"
            strokeDasharray="10 14"
          />
          <circle r="585" stroke="#1E2D45" strokeOpacity="0.07" strokeWidth="1" />
          <circle
            r="660"
            stroke="#1D6FA5"
            strokeOpacity="0.08"
            strokeWidth="1"
            strokeDasharray="4 18"
          />

          {/* Subtle horizontal & vertical executive axis lines */}
          <line x1="-760" y1="0" x2="-470" y2="0" stroke="#C99A2E" strokeOpacity="0.28" strokeWidth="1" />
          <line x1="470" y1="0" x2="760" y2="0" stroke="#C99A2E" strokeOpacity="0.28" strokeWidth="1" />
          <circle cx="-470" cy="0" r="3" fill="#C99A2E" fillOpacity="0.55" />
          <circle cx="470" cy="0" r="3" fill="#C99A2E" fillOpacity="0.55" />
        </g>

        {/* 6. Subtle Technical Vector Nodes & Crosshairs on side wings */}
        <g stroke="#1E2D45" strokeOpacity="0.2" strokeWidth="1.2" fill="none">
          {/* Top-left registration */}
          <path d="M 72 128 L 72 104 L 96 104" />
          <circle cx="156" cy="210" r="3.5" fill="#C99A2E" fillOpacity="0.45" stroke="none" />
          <line x1="156" y1="210" x2="290" y2="210" strokeOpacity="0.12" />

          {/* Bottom-left registration */}
          <path d="M 72 996 L 72 1020 L 96 1020" />

          {/* Top-right registration */}
          <path d="M 1848 128 L 1848 104 L 1824 104" />
          <circle cx="1764" cy="210" r="3.5" fill="#C99A2E" fillOpacity="0.45" stroke="none" />
          <line x1="1630" y1="210" x2="1764" y2="210" strokeOpacity="0.12" />

          {/* Bottom-right registration */}
          <path d="M 1848 996 L 1848 1020 L 1824 1020" />
        </g>
      </svg>
    </div>
  );
}
