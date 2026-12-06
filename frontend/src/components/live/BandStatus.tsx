"use client";
import { TONE } from "@/lib/colors";
import type { LiveView } from "@/lib/liveStatus";

/** Bridge → band → wrist → wearer: where the chain breaks, in plain words, with one "what to do" line. */
export function BandStatus({ view }: { view: LiveView }) {
  return (
    <section className="card flex shrink-0 min-w-0 flex-col overflow-hidden rounded-xl" aria-label="Band status">
      <ol className="grid min-w-0 grid-cols-4">
        {view.steps.map((s, i) => {
          const t = TONE[s.tone];
          return (
            <li key={s.key} className="relative flex min-w-0 items-center gap-2.5 px-4 py-2" style={{ background: s.tone === "bad" ? t.bg : undefined }}>
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: t.fg }}>
                {s.tone === "ok" || s.tone === "accent" ? "✓" : s.tone === "bad" ? "!" : s.tone === "warn" ? "!" : i + 1}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[11px] font-medium text-slate-500">{s.title}</span>
                <span className="block truncate text-[13.5px] font-semibold" style={{ color: s.tone === "neutral" ? "#475569" : t.text }}>{s.value}</span>
              </span>
              {i < 3 && <span className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-slate-300" aria-hidden>›</span>}
            </li>
          );
        })}
      </ol>
      {view.hint && (
        <div className="flex min-w-0 items-center gap-2 border-t px-4 py-1.5 text-[12.5px]"
          style={{ background: TONE[view.hint.tone].bg, borderColor: TONE[view.hint.tone].fg + "40", color: TONE[view.hint.tone].text }}>
          <span className="shrink-0 font-semibold">What to do:</span>
          <span className="min-w-0 truncate" title={view.hint.text}>{view.hint.text}</span>
        </div>
      )}
    </section>
  );
}
