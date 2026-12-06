import { TONE, type Tone } from "@/lib/colors";

export function Pill({ tone, children, dot = true, pulse, className = "" }: { tone: Tone; children: React.ReactNode; dot?: boolean; pulse?: boolean; className?: string }) {
  const t = TONE[tone];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${className}`}
      style={{ color: t.text, background: t.bg, boxShadow: `inset 0 0 0 1px ${t.fg}33` }}>
      {dot && <i className={`h-1.5 w-1.5 rounded-full ${pulse ? "animate-pulse" : ""}`} style={{ background: t.fg }} />}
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
