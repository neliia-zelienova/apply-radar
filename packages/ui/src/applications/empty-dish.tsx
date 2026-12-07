import { useEffect, useRef } from "react";

/** Where the head (dish, legs and cabin) turns, on top of the tower. */
const PIVOT = { x: 60, y: 60 };
/** How far the head tilts either way (degrees): it always points at the sky. */
const MAX_TILT = 55;
/** Locked on, for "nothing matches": tilted a little to the right. */
const LOCKED_TILT = 35;
/** From the pivot to the "?" blip it has locked on to. */
const BLIP_DISTANCE = 76;

/** No pointer movement for this long: it goes back to scanning the sky (ms). */
const IDLE_MS = 2500;
/** Length of the sweep after a click, before `onTry` (ms). */
const SWEEP_MS = 1200;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const rotate = (deg: number) => `rotate(${deg.toFixed(2)}deg)`;

/**
 * The empty list's picture: a radio telescope listening for a signal, drawn
 * flat in the radar's teal like the app's icons. Its head tilts towards the
 * mouse anywhere on the page, and slowly scans the sky when the mouse rests or
 * on touch screens, with signal arcs pulsing from its cabin. It moves only
 * while on screen and the tab is visible. Still, pointing up, with `animated`
 * false (radar effects off) or reduced motion.
 *
 * With `onTry` it's a button: a click sends it on a quick sweep that finds
 * nothing, then `onTry` runs (without motion, straight away).
 *
 * `locked`: it has locked on, a contact blip in its sights (the radar works,
 * but nothing matches, e.g. a search): a still picture, never a button.
 */
export const EmptyDish = ({
  animated = true,
  locked = false,
  onTry: onTryProp,
}: {
  animated?: boolean;
  locked?: boolean;
  onTry?: () => void;
}) => {
  // Locked on, there's nothing to try.
  const onTry = locked ? undefined : onTryProp;
  const live = animated && !locked;

  const svgRef = useRef<SVGSVGElement>(null);
  const headRef = useRef<SVGGElement>(null);
  // A sweep asked for by a click, and how to wake the animation for it.
  const sweepRef = useRef<{ start: number; done: () => void } | null>(null);
  const wakeRef = useRef<() => void>(() => {});
  const onTryRef = useRef(onTry);
  onTryRef.current = onTry;

  useEffect(() => {
    const svg = svgRef.current;
    const head = headRef.current;
    if (!live || !svg || !head || prefersReducedMotion()) return;

    let tilt = 0;
    let pointerX: number | null = null;
    let lastMove = -Infinity;
    let visible = true;
    let frame = 0;

    const tick = (now: number) => {
      frame = 0;
      let target: number;
      let ease = 0.08;
      const sweep = sweepRef.current;
      if (sweep) {
        // Left, right and back: a quick look around that finds nothing.
        const t = Math.min(1, (now - sweep.start) / SWEEP_MS);
        target = -MAX_TILT * Math.sin(t * 2 * Math.PI);
        ease = 0.22;
        if (t >= 1) {
          sweepRef.current = null;
          sweep.done();
        }
      } else if (pointerX !== null && now - lastMove < IDLE_MS) {
        const box = svg.getBoundingClientRect();
        // Tilts fully only for a pointer well to the side: no twitching nearby.
        target = MAX_TILT * Math.tanh((pointerX - (box.left + box.width / 2)) / 300);
      } else {
        // Scanning the sky.
        target = 42 * Math.sin(now / 2400);
      }
      tilt += (target - tilt) * ease;
      // Written straight to the SVG: no React render per frame.
      head.style.transform = rotate(tilt);
      if (visible && !document.hidden) frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
    };
    wakeRef.current = wake;

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointerX = event.clientX;
      lastMove = performance.now();
      wake();
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      wake();
    });
    observer.observe(svg);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", wake);
    wake();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", wake);
      wakeRef.current = () => {};
      head.style.transform = "";
      // A sweep cut short still gets its answer.
      const sweep = sweepRef.current;
      sweepRef.current = null;
      sweep?.done();
    };
  }, [live]);

  const onClick = () => {
    if (!onTry || sweepRef.current) return;
    if (!live || prefersReducedMotion()) {
      onTry();
      return;
    }
    sweepRef.current = { start: performance.now(), done: () => onTryRef.current?.() };
    wakeRef.current();
  };

  const fill = "fill-teal-500/10 dark:fill-teal-400/10";
  const blip = {
    x: PIVOT.x + BLIP_DISTANCE * Math.sin((LOCKED_TILT * Math.PI) / 180),
    y: PIVOT.y - BLIP_DISTANCE * Math.cos((LOCKED_TILT * Math.PI) / 180),
  };

  const picture = (
    <svg
      ref={svgRef}
      width="160"
      height="152"
      viewBox="0 -16 120 114"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`empty-dish select-none overflow-visible ${live ? "empty-dish--live" : ""}`}
    >
      <g className="stroke-teal-500 dark:stroke-teal-400">
        {/* Tower: braced legs, a platform on top and an equipment box below. */}
        <path d="M54 64L46 96M66 64L74 96" strokeWidth="1.2" />
        <path d="M51 76H69" strokeWidth="0.75" />
        <path d="M54 64L69 76M66 64L51 76M51 76L71 88M69 76L49 88" strokeWidth="0.6" strokeOpacity="0.7" />
        <rect x="52.5" y="86" width="15" height="10" rx="1.5" strokeWidth="0.85" className={fill} />
        <path d="M56 91H64" strokeWidth="0.6" strokeOpacity="0.7" />
        <path d="M38 96H82" strokeWidth="1.2" />
        <rect x="49" y="61" width="22" height="3.5" rx="1.5" strokeWidth="0.85" className={fill} />

        <g
          ref={headRef}
          className="empty-dish-head"
          style={locked ? { transform: rotate(LOCKED_TILT) } : undefined}
        >
          {/* Bowl: its underside with the truss, then the rim seen a little from above. */}
          <path d="M30 44A30 16 0 0 0 90 44" strokeWidth="1.05" className={fill} />
          <path
            d="M38 47.5L57 59M82 47.5L63 59M48 49L58.5 59.5M72 49L61.5 59.5"
            strokeWidth="0.55"
            strokeOpacity="0.6"
          />
          <ellipse cx="60" cy="44" rx="30" ry="5" strokeWidth="1" className={fill} />
          {/* Central cone. */}
          <path d="M55.5 45L57.5 37.5H62.5L64.5 45" strokeWidth="0.85" className={fill} />
          {/* Quadripod legs up to the cabin, with a mast and its light. */}
          <path d="M31.5 44.5L56 17M88.5 44.5L64 17" strokeWidth="0.9" />
          <path d="M45 48.5L57 17M75 48.5L63 17" strokeWidth="0.6" strokeOpacity="0.6" />
          <rect x="54" y="10" width="12" height="8" rx="1.8" strokeWidth="0.9" className={fill} />
          <path d="M60 10V5" strokeWidth="0.75" />
          <circle
            cx="60"
            cy="3.5"
            r="2"
            stroke="none"
            className={`fill-teal-500 dark:fill-teal-400 ${live ? "empty-dish-beacon" : ""}`}
          />
          {/* Signal arcs, only while it listens. */}
          {live && (
            <g strokeWidth="1.05" className="empty-dish-waves">
              <path className="empty-dish-wave" d="M53 -3a10 10 0 0 1 14 0" />
              <path className="empty-dish-wave [animation-delay:0.3s]" d="M48 -9a17 17 0 0 1 24 0" />
              <path className="empty-dish-wave [animation-delay:0.6s]" d="M43 -15a24 24 0 0 1 34 0" />
            </g>
          )}
        </g>
        <circle cx={PIVOT.x} cy={PIVOT.y} r="2" stroke="none" className="fill-teal-500 dark:fill-teal-400" />
      </g>

      {/* Locked on: a contact in its sights, but not a match. */}
      {locked && (
        <g transform={`translate(${blip.x.toFixed(2)} ${blip.y.toFixed(2)})`}>
          <circle r="7" strokeWidth="0.85" className="empty-dish-ping stroke-teal-500 dark:stroke-teal-400" />
          <circle
            r="6.5"
            strokeWidth="0.85"
            className="fill-teal-50 stroke-teal-500 dark:fill-teal-950 dark:stroke-teal-400"
          />
          <text y="3.2" textAnchor="middle" fontSize="9" fontWeight={700} className="fill-teal-600 font-sans dark:fill-teal-300">
            ?
          </text>
        </g>
      )}
    </svg>
  );

  if (!onTry) return picture;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Scan for applications"
      title="Scan for applications"
      className="cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/50"
    >
      {picture}
    </button>
  );
};
