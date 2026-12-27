import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Check, ChevronRight } from "lucide-react";
import { ApplicationStatus, getStatusLabel } from "@apply-radar/shared";
import { RadarLogo, STATUS_PILL, useRadarEffects } from "@apply-radar/ui";
import { StatusIcon } from "../../components/radar/status-icon";
import { Window } from "./demo-window";
import { prefersReducedMotion } from "./motion";

const STEP_MS = 7000;

const Pill = ({ status }: { status: ApplicationStatus }) => (
  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${STATUS_PILL[status]}`}>
    {getStatusLabel(status)}
  </span>
);

/** An application row, like the dashboard's. */
const Row = ({ company, position, children }: { company: string; position: string; children: ReactNode }) => (
  <div className="flex items-center gap-3 rounded-xl border border-black/5 bg-black/[0.02] px-3 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
    <div className="min-w-0 flex-1">
      <div className="truncate text-sm font-semibold text-gray-900 dark:text-slate-100">{company}</div>
      <div className="truncate text-xs text-gray-500 dark:text-slate-400">{position}</div>
    </div>
    <div className="flex shrink-0 items-center gap-1.5">{children}</div>
  </div>
);

/**
 * Things to ask, each with the Blipfer tool the agent calls (real names, from
 * apps/api/src/mcp/mcp-tools.service.ts) and what comes back.
 */
const EXCHANGES: { label: string; prompt: string; tool: string; answer: ReactNode }[] = [
  {
    label: "Add a job",
    prompt: "Add this job to Blipfer: careers.example.com/jobs/staff-engineer",
    tool: "add_application_from_link",
    answer: (
      <>
        <p>Added it, with a short note about the role:</p>
        <div className="mt-2">
          <Row company="Orbit Analytics" position="Staff Engineer">
            <StatusIcon status={ApplicationStatus.PENDING} />
          </Row>
        </div>
      </>
    ),
  },
  {
    label: "This week",
    prompt: "What's on this week?",
    tool: "search_summary",
    answer: (
      <ul className="flex flex-col gap-1.5">
        <li>
          <span className="font-semibold text-gray-900 dark:text-slate-100">Thu, 14:00:</span>{" "}
          technical interview with Northwind Labs.
        </li>
        <li>
          <span className="font-semibold text-gray-900 dark:text-slate-100">Fri, 10:00:</span>{" "}
          intro call with Copperleaf.
        </li>
        <li>Bluefin Health hasn't answered in 9 days. Want me to draft a follow-up?</li>
      </ul>
    ),
  },
  {
    label: "Move to offer",
    prompt: "Northwind made an offer! Move them to Offer and note the salary: 95k.",
    tool: "update_application",
    answer: (
      <>
        <p>Congratulations! Done:</p>
        <div className="mt-2">
          <Row company="Northwind Labs" position="Senior Front-end Engineer">
            <span className="opacity-50 line-through decoration-1">
              <Pill status={ApplicationStatus.INTERVIEW} />
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-gray-400 dark:text-slate-500" />
            <Pill status={ApplicationStatus.OFFERED} />
          </Row>
        </div>
        <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">Notes: "Salary: 95k"</p>
      </>
    ),
  },
];

/** One exchange in the mock agent window: the request, the tool call, the answer. */
const Exchange = ({ prompt, tool, answer }: (typeof EXCHANGES)[number]) => (
  <div className="flex min-h-[260px] flex-col gap-3 text-left text-sm text-gray-600 dark:text-slate-300">
    <div className="demo-fill flex gap-2 rounded-xl bg-black/[0.04] px-3 py-2 text-gray-900 dark:bg-white/[0.06] dark:text-slate-100">
      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
      <span className="min-w-0 break-words">{prompt}</span>
    </div>
    <div
      className="demo-fill flex min-w-0 items-center gap-2 self-start rounded-full border border-teal-500/25 bg-teal-500/[0.07] py-1 pl-1.5 pr-3 text-xs text-teal-900 dark:text-teal-100"
      style={{ animationDelay: "450ms" }}
    >
      <RadarLogo size={16} />
      <span className="truncate font-mono">blipfer · {tool}</span>
      <Check className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" strokeWidth={3} />
    </div>
    <div className="demo-fill" style={{ animationDelay: "1000ms" }}>
      {answer}
    </div>
  </div>
);

/**
 * A mock AI agent connected to Blipfer: three requests that play in turn until
 * you pick one, like How it works.
 */
export const AgentDemo = () => {
  const { enabled: effects } = useRadarEffects();
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);

  useEffect(() => {
    if (!auto || !effects || prefersReducedMotion()) return;
    const timer = window.setTimeout(() => setActive((i) => (i + 1) % EXCHANGES.length), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [active, auto, effects]);

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Ask your AI agent" className="flex flex-wrap justify-center gap-2 lg:justify-start">
        {EXCHANGES.map((exchange, i) => {
          const isActive = i === active;
          return (
            <button
              key={exchange.label}
              type="button"
              role="tab"
              id={`agent-step-${i}`}
              aria-selected={isActive}
              aria-controls="agent-panel"
              onClick={() => {
                setActive(i);
                setAuto(false);
              }}
              className={`relative cursor-pointer overflow-hidden rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-4 focus-visible:ring-teal-500/30 ${
                isActive
                  ? "border-teal-500/40 bg-white text-teal-800 shadow-sm dark:border-teal-400/30 dark:bg-teal-500/20 dark:text-teal-100"
                  : "border-black/5 bg-white/60 text-gray-500 hover:text-gray-800 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              {exchange.label}
              {/* Time left on this one while they play by themselves */}
              {isActive && auto && effects && (
                <span
                  key={active}
                  aria-hidden
                  className="demo-progress absolute bottom-0 left-0 h-0.5 bg-teal-500"
                  style={{ animationDuration: `${STEP_MS}ms` }}
                />
              )}
            </button>
          );
        })}
      </div>
      <div id="agent-panel" role="tabpanel" aria-labelledby={`agent-step-${active}`}>
        <Window url="AI agent · connected to Blipfer">
          {/* Remount so each exchange plays again */}
          <Exchange key={active} {...EXCHANGES[active]} />
        </Window>
      </div>
    </div>
  );
};
