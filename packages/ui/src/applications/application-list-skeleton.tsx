/**
 * Placeholder rows while applications load: shaped like ApplicationList's rows
 * (same grid, so the real list takes their place without a jump), with a soft
 * pulse. Fades in after a short delay (.list-skeleton in styles.css), so a fast
 * load shows nothing instead of a flash; no pulse with prefers-reduced-motion.
 */
const Bar = ({ className = "" }: { className?: string }) => (
  <span className={`block rounded-full bg-gray-900/[0.07] dark:bg-white/[0.08] ${className}`} />
);

// Varied widths, so the rows don't look like a pattern.
const ROWS = [
  { name: "w-36", position: "w-48", step: "w-40" },
  { name: "w-28", position: "w-40", step: "w-32" },
  { name: "w-44", position: "w-36", step: "w-44" },
  { name: "w-32", position: "w-44", step: "w-28" },
];

export const ApplicationListSkeleton = ({
  label = "Loading your applications…",
  rows = ROWS.length,
}: {
  label?: string;
  rows?: number;
}) => (
  <div role="status" className="list-skeleton text-left">
    <span className="sr-only">{label}</span>
    <ul aria-hidden className="flex flex-col gap-2 motion-safe:animate-pulse">
      {ROWS.slice(0, rows).map((row, i) => (
        <li
          key={i}
          data-radar-avoid
          className="rounded-2xl border border-[var(--border-subtle)]"
          style={{ background: "var(--surface-card)" }}
        >
          {/* Same columns as a real row: name | next step | status | date | actions. */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1.5 px-3 py-3 sm:px-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_8.5rem_6.5rem_8rem] md:gap-x-3">
            <div className="flex min-w-0 items-center gap-3">
              <Bar className="h-2.5 w-2.5 shrink-0" />
              <div className="flex min-w-0 flex-col gap-2 py-0.5">
                <Bar className={`h-3.5 max-w-full ${row.name}`} />
                <Bar className={`h-3 max-w-full ${row.position}`} />
              </div>
            </div>
            <div className="col-span-3 col-start-1 row-start-2 pl-[22px] md:col-span-1 md:col-start-auto md:row-start-auto md:pl-0">
              <Bar className={`h-6 max-w-full ${row.step}`} />
            </div>
            <div className="col-start-2 row-start-1 justify-self-end md:col-start-auto md:row-start-auto md:justify-self-start">
              <Bar className="h-8 w-24" />
            </div>
            <Bar className="hidden h-3 w-16 md:block" />
            <div className="col-start-3 row-start-1 flex justify-end md:col-start-auto md:row-start-auto">
              <Bar className="h-8 w-8" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  </div>
);
