"use client";
import type { ButtonHTMLAttributes } from "react";

type Tone = "cyan" | "amber" | "crimson" | "neutral";
const TONES: Record<Tone, string> = {
  cyan: "border-[#00F0FF]/40 text-[#00F0FF] hover:bg-[#00F0FF]/10 hover:shadow-[0_0_14px_rgba(0,240,255,0.25)]",
  amber: "border-[#FFB020]/40 text-[#FFB020] hover:bg-[#FFB020]/10 hover:shadow-[0_0_14px_rgba(255,176,32,0.25)]",
  crimson: "border-[#FF2A5F]/40 text-[#FF2A5F] hover:bg-[#FF2A5F]/10 hover:shadow-[0_0_14px_rgba(255,42,95,0.25)]",
  neutral: "border-[#2A2F3A] text-zinc-300 hover:bg-white/5",
};

export function Btn({ tone = "neutral", small, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; small?: boolean }) {
  return (
    <button
      {...p}
      className={`mono rounded-sm border bg-black/30 uppercase tracking-widest transition disabled:cursor-not-allowed disabled:opacity-40 ${
        small ? "px-2 py-1 text-[10px]" : "px-3 py-1.5 text-[11px]"
      } ${TONES[tone]} ${className}`}
    />
  );
}
