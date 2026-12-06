import type { Block, Status } from "./types";

// Clinical Light palette.
export const C = {
  bg: "#F8FAFC",
  panel: "#FFFFFF",
  border: "#E2E8F0",
  ink: "#0F172A",
  muted: "#64748B",
  faint: "#94A3B8",
  ok: "#10B981",
  okSoft: "#ECFDF5",
  warn: "#F59E0B",
  warnSoft: "#FFFBEB",
  bad: "#EF4444",
  badSoft: "#FEF2F2",
  accent: "#2563EB",
  accentSoft: "#EFF6FF",
  violet: "#8B5CF6",
  gray: "#94A3B8",
};

export type Tone = "ok" | "warn" | "bad" | "neutral" | "accent";
export const TONE: Record<Tone, { fg: string; bg: string; text: string }> = {
  ok: { fg: C.ok, bg: C.okSoft, text: "#047857" },
  warn: { fg: C.warn, bg: C.warnSoft, text: "#B45309" },
  bad: { fg: C.bad, bg: C.badSoft, text: "#B91C1C" },
  accent: { fg: C.accent, bg: C.accentSoft, text: "#1D4ED8" },
  neutral: { fg: C.gray, bg: "#F1F5F9", text: "#475569" },
};

export function statusTone(s: Status | null | undefined): Tone {
  switch (s) {
    case "VERIFIED": return "ok";
    case "MOTION_GATED": return "warn";
    case "UNVERIFIED_WEARER": return "bad";
    default: return "neutral";
  }
}
export const statusColor = (s: Status | null | undefined) => TONE[statusTone(s)].fg;

export function blockTone(s: Block["status"]): Tone {
  switch (s) {
    case "VERIFIED": return "ok";
    case "GATED": return "warn";
    case "QUARANTINED": return "bad";
    default: return "neutral";
  }
}
export const blockColor = (s: Block["status"]) => TONE[blockTone(s)].fg;

export function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

export function mix(c1: [number, number, number], c2: [number, number, number], t: number): string {
  const k = Math.max(0, Math.min(1, t));
  return `rgb(${Math.round(lerp(c1[0], c2[0], k))},${Math.round(lerp(c1[1], c2[1], k))},${Math.round(lerp(c1[2], c2[2], k))})`;
}
export const RGB_OK: [number, number, number] = [16, 185, 129];
export const RGB_BAD: [number, number, number] = [239, 68, 68];
