export function Tag({ color, children, pulse }: { color: string; children: React.ReactNode; pulse?: boolean }) {
  return (
    <span
      className={`mono inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[10px] uppercase tracking-widest ${pulse ? "animate-pulse" : ""}`}
      style={{ color, borderColor: color + "66", background: color + "14" }}
    >
      {children}
    </span>
  );
}

export function LockIcon({ size = 11, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}
