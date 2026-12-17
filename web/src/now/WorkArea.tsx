import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ToolStep } from "@/lib/toolSteps";
import { StepIcon } from "./icons";
import { chipsFor, filesFor, money, pathOf, readLines, titleOf, type ChipState, type Meter, type ShownStep } from "./model";

/** One turn as the work area shows it: the live one, or a finished one from the log. */
export interface ShownTurn {
  steps: ShownStep[];
  running: boolean;
  title: string | null;
  /** Milliseconds since the epoch. */
  started: number | null;
  ended: number | null;
  cost: number | null;
  /** Token counts, known only for the live turn. */
  meter: Meter | null;
  /** When the turn started waiting on the operator, while it still is. */
  waitingSince: number | null;
}

// The waiting chip's class is not "ask", which names the approval card.
const CHIP_CLASS: Record<ChipState, string | undefined> = {
  done: undefined,
  live: "live",
  ask: "wait",
  failed: "failed",
  allowed: "ok-sent",
};

// The chip row's padding at its end, beyond the last chip.
const CHIP_END = 40;

/** A figure in Doto, whose dot-matrix colon and point read as plus signs, so the
 *  separators are set in the mono face instead. */
function Fig({ text }: { text: string }) {
  return (
    <>
      {text.split(/([:.,])/).map((part, i) =>
        /^[:.,]$/.test(part) ? (
          <i className="p" key={i}>
            {part}
          </i>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

function Elapsed({ ms }: { ms: number }) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60)
    return (
      <>
        <Fig text={String(s)} />
        <u>s</u>
      </>
    );
  return (
    <>
      <Fig text={String(Math.floor(s / 60))} />
      <u>m</u>
      <Fig text={String(s % 60).padStart(2, "0")} />
      <u>s</u>
    </>
  );
}

/** A wait, as a clock: minutes and seconds. */
function Clock({ ms }: { ms: number }) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return <Fig text={`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`} />;
}

const tokens = (m: Meter) =>
  `${m.input.toLocaleString()} tokens in, ${m.output.toLocaleString()} out` +
  (m.cached ? `, ${m.cached.toLocaleString()} of the input from cache` : "");

function Facts({ turn }: { turn: ShownTurn }) {
  const [now, setNow] = useState(Date.now);
  const ticking = turn.running || !!turn.waitingSince;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  const end = turn.running ? now : turn.ended;
  const cost = turn.meter?.cost ?? turn.cost;
  return (
    <div className="facts">
      <div>
        <small>Started</small>
        <span>{turn.started ? <Fig text={hhmm(turn.started)} /> : <u>Not yet</u>}</span>
      </div>
      {turn.waitingSince ? (
        <div>
          <small>Waiting for you</small>
          <span className="wait">
            <Clock ms={now - turn.waitingSince} />
          </span>
        </div>
      ) : (
        <div>
          <small>Elapsed</small>
          <span>{turn.started && end ? <Elapsed ms={end - turn.started} /> : <Fig text="0" />}</span>
        </div>
      )}
      <div>
        <small>Actions</small>
        <span>
          <Fig text={String(turn.steps.length)} />
        </span>
      </div>
      <div title={turn.meter ? tokens(turn.meter) : undefined}>
        <small>Cost</small>
        <span>
          {cost === null ? (
            <u>Not reported</u>
          ) : (
            <>
              <u className="pre">$</u>
              <Fig text={money(cost)} />
            </>
          )}
        </span>
      </div>
    </div>
  );
}

function Viewer({ step }: { step: ToolStep | null }) {
  if (!step)
    return (
      <div className="viewer">
        <div className="vhead">
          <strong>No file open</strong>
        </div>
        <div className="vbody" id="vbody">
          <p className="empty-v">
            <span>Files open here as the agent reads them.</span>
          </p>
        </div>
      </div>
    );
  const path = pathOf(step) ?? step.name;
  const lines = readLines(step.result);
  return (
    <div className="viewer">
      <div className="vhead">
        <strong>{path}</strong>
        <span>{lines.length ? `${lines.length} lines read` : step.outcome === "failed" ? "Did not work" : ""}</span>
      </div>
      <div className="vbody" id="vbody">
        {lines.length ? (
          <ol className="lines" aria-label={`Lines of ${path}`}>
            {lines.map((line) => (
              <li key={line.n} data-line={line.n}>
                <span className="lnum">{line.n}</span>
                <span className={"tx" + (/^#\s/.test(line.text) ? " h1" : "")}>{line.text}</span>
              </li>
            ))}
          </ol>
        ) : (
          <pre className="plain">{step.result}</pre>
        )}
      </div>
    </div>
  );
}

/** The work area: what one turn did. Its title and figures, a chip for each step, the
 *  files it touched, and the open file. */
export function WorkArea({ turn, picked, pick }: { turn: ShownTurn; picked: number | null; pick: (step: number) => void }) {
  const chips = chipsFor(turn.steps, turn.running);
  const files = filesFor(turn.steps);
  // Until something is picked, the open file follows the agent's latest read, or else
  // the latest step that named a file.
  const reads = chips.filter((c) => turn.steps[c.n - 1].name === "read" && turn.steps[c.n - 1].outcome === "ok");
  const latestFile = (reads.at(-1) ?? [...chips].reverse().find((c) => c.file))?.n ?? null;
  const open = picked ?? latestFile;
  const openStep = open ? turn.steps[open - 1] : null;
  const openPath = openStep ? pathOf(openStep) : null;

  const list = useRef<HTMLOListElement>(null);
  // Keep the newest chip in view as steps arrive.
  // The row scrolls so that a whole chip, never part of one, starts at its left edge.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const snap = (smooth: boolean) => {
      el.style.paddingRight = "";
      const max = el.scrollWidth - el.clientWidth;
      el.classList.toggle("scrolled", max > 4);
      if (max <= 0) return;
      const base = el.getBoundingClientRect().left - el.scrollLeft;
      const inset = parseFloat(getComputedStyle(el).paddingLeft) || 0;
      const starts = [...el.children].map((li) => li.getBoundingClientRect().left - base - inset);
      const left = starts.find((x) => x >= max - 1) ?? max;
      el.style.paddingRight = `${CHIP_END + left - max}px`;
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollTo({ left, behavior: smooth && !calm ? "smooth" : "auto" });
    };
    snap(true);
    // Chip widths change once the interface font arrives.
    let live = true;
    void document.fonts.ready.then(() => live && snap(false));
    return () => {
      live = false;
    };
  }, [chips.length]);

  return (
    <section className="workarea" aria-label="The work">
      <div className="runhead">
        <h2 className={turn.title ? undefined : "pending"}>{titleOf(turn.title)}</h2>
        <Facts turn={turn} />
      </div>
      <ol className="chips" ref={list} aria-label="Actions">
        {chips.map((chip) => (
          <li key={chip.n} className={turn.running && chip.n === chips.length ? "new" : undefined}>
            <button
              type="button"
              className={CHIP_CLASS[chip.state]}
              aria-pressed={chip.n === open}
              data-step={chip.n}
              onClick={() => pick(chip.n)}
            >
              <i className="sq" />
              <span className="n">{String(chip.n).padStart(2, "0")}</span>
              <StepIcon icon={chip.icon} />
              {chip.label}
            </button>
          </li>
        ))}
      </ol>
      <div className="desk">
        <aside className="files" aria-label="Files in this run">
          <h3>Files</h3>
          {files.length ? (
            files.map((f) => (
              <button
                type="button"
                key={f.path}
                className="file"
                aria-current={f.path === openPath}
                onClick={() => pick(f.step)}
              >
                <b>{f.path}</b>
                <em>{f.action}</em>
                {f.preview && <q>{f.preview}</q>}
              </button>
            ))
          ) : (
            <p className="nofiles">None yet</p>
          )}
        </aside>
        <Viewer step={openStep} />
      </div>
    </section>
  );
}
