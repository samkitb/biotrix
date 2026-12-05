import type { Block, Status } from "./types";

export const C = {
  cyan: "#00F0FF",
  amber: "#FFB020",
  crimson: "#FF2A5F",
  gray: "#6B7280",
  violet: "#A78BFA",
  bg: "#06070A",
  panel: "#0B0D12",
  border: "#1A1D24",
};

export function statusColor(s: Status | null | undefined): string {
  switch (s) {
    case "VERIFIED": return C.cyan;
    case "MOTION_GATED": return C.amber;
    case "UNVERIFIED_WEARER": return C.crimson;
    default: return C.gray;
  }
}

export function blockColor(s: Block["status"]): string {
  switch (s) {
    case "VERIFIED": return C.cyan;
    case "GATED": return C.amber;
    case "QUARANTINED": return C.crimson;
    default: return C.gray;
  }
}

export function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

export function mix(c1: [number, number, number], c2: [number, number, number], t: number): string {
  const k = Math.max(0, Math.min(1, t));
  return `rgb(${Math.round(lerp(c1[0], c2[0], k))},${Math.round(lerp(c1[1], c2[1], k))},${Math.round(lerp(c1[2], c2[2], k))})`;
}
export const RGB_CYAN: [number, number, number] = [0, 240, 255];
export const RGB_CRIMSON: [number, number, number] = [255, 42, 95];
