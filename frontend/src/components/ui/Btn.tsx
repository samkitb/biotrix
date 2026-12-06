"use client";
import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "danger" | "warn" | "ghost";
const V: Record<Variant, string> = {
  primary: "bg-slate-900 text-white border-slate-900 hover:bg-slate-800",
  secondary: "bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300",
  danger: "bg-white text-red-600 border-red-200 hover:bg-red-50",
  warn: "bg-white text-amber-700 border-amber-200 hover:bg-amber-50",
  ghost: "bg-transparent text-slate-500 border-transparent hover:bg-slate-100 hover:text-slate-800",
};

export function Btn({ variant = "secondary", small, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; small?: boolean }) {
  return (
    <button
      {...p}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border font-medium shadow-xs transition disabled:cursor-not-allowed disabled:opacity-45 ${
        small ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]"
      } ${V[variant]} ${className}`}
    />
  );
}
