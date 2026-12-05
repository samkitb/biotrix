import type { ReactNode } from "react";

export function Panel({ title, right, children, className = "" }: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-md ${className}`}>
      {title && (
        <header className="flex items-center justify-between border-b border-[#1A1D24] px-3 py-2">
          <h2 className="mono text-[10px] font-medium uppercase tracking-[0.25em] text-zinc-400">{title}</h2>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}
