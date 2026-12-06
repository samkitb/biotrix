import type { ReactNode } from "react";

export function Panel({ title, right, children, className = "" }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card min-w-0 rounded-xl ${className}`}>
      {title && (
        <header className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
          <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
          {right}
        </header>
      )}
      {children}
    </section>
  );
}
