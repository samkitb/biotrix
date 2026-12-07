/** Biotrix app mark: dark rounded tile with a green pulse trace (matches the pitch deck logo). */
export function BiotrixMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="7" fill="#0F172A" />
      <path d="M5 17h5.5l2.2-5.5 3.6 10 2.6-7.5 1.6 3H27" fill="none" stroke="#10B981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
