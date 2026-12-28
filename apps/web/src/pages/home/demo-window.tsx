import type { ReactNode } from "react";

/** Mock browser window around a demo. */
export const Window = ({ url, children }: { url: string; children: ReactNode }) => (
  <div className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-xl shadow-slate-900/10 dark:border-white/10 dark:bg-[#0b1426] dark:shadow-black/40">
    <div className="flex items-center gap-2 border-b border-black/5 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
      <span className="h-2.5 w-2.5 rounded-full bg-red-400/80" />
      <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
      <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
      <span className="ml-2 truncate rounded-full bg-black/[0.05] px-3 py-0.5 text-[11px] text-slate-500 dark:bg-white/10 dark:text-slate-400">
        {url}
      </span>
    </div>
    <div className="relative p-4 sm:p-5">{children}</div>
  </div>
);
