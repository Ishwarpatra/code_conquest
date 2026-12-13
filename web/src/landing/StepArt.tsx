/** Four tiny looping drawings for the "how it works" cards. Motion is in landing.css. */
export function StepArt({ step }: { step: 0 | 1 | 2 | 3 | 4 }) {
  return (
    <svg viewBox="0 0 120 70" className={`step-art step-art-${step}`} aria-hidden="true">
      {step === 0 ? (
        <g>
          <rect className="sa-tray" x="26" y="48" width="68" height="10" rx="3" />
          <g className="sa-file sa-f1"><rect x="34" y="8" width="20" height="26" rx="3" /><path d="M39 16h10M39 21h10M39 26h6" /></g>
          <g className="sa-file sa-f2"><rect x="62" y="8" width="20" height="26" rx="3" /><path d="M67 16h10M67 21h10M67 26h6" /></g>
        </g>
      ) : step === 1 ? (
        <g>
          <g className="sa-lines"><path d="M22 14h56M22 24h74M22 34h48M22 44h64M22 54h40" /></g>
          <g className="sa-glass"><circle cx="0" cy="0" r="11" /><path d="M8 8l9 9" /></g>
          <circle className="sa-flag" cx="96" cy="24" r="4" />
        </g>
      ) : step === 2 ? (
        <g>
          <polygon className="sa-judge" points="60,6 86,52 34,52" />
          <circle cx="52" cy="38" r="3.4" className="sa-eye" /><circle cx="68" cy="38" r="3.4" className="sa-eye" />
          <path className="sa-brow" d="M64 29h9" />
          <g className="sa-gavel"><rect x="88" y="22" width="18" height="8" rx="2" /><path d="M97 30v22" /></g>
        </g>
      ) : step === 4 ? (
        <g>
          <rect className="sa-page" x="34" y="8" width="38" height="50" rx="4" />
          <path className="sa-page-l" d="M42 20h22M42 28h22M42 36h14" />
          <path className="sa-link" d="M80 40a9 9 0 0 1 0-13l6-6a9 9 0 0 1 13 13l-4 4M96 38a9 9 0 0 1 0 13l-6 6a9 9 0 0 1-13-13l4-4" />
        </g>
      ) : (
        <g>
          <polygon className="sa-tri" points="60,8 98,62 22,62" />
          <clipPath id="sa-clip"><polygon points="60,8 98,62 22,62" /></clipPath>
          <rect className="sa-fill" x="20" y="8" width="80" height="56" clipPath="url(#sa-clip)" />
        </g>
      )}
    </svg>
  );
}
