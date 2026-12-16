import { RunView } from "@/visuals/RunView";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ToolStep } from "@/lib/toolSteps";
import type { Job, Approval } from "@/lib/api";
import { stepWords } from "@/thread/steps";
import { withoutLabel } from "@/lib/outside";
import { RunMap, type PageEnd } from "./RunMap";
import { Prompts } from "./Prompts";
import { WorkSurface } from "./WorkSurface";
import { stationFor } from "./Station";

interface Props {
  initialStep: number | null;
  steps: ToolStep[];
  request?: string;
  reply?: string;
  draft: string;
  addToDraft: (text: string) => void;
  running: boolean;
  replay: Job | null;
  approval?: Approval;
  onExit: () => void;
  review: () => void;
  hud: { step: number | null } | null;
  onPick: (i: number) => void;
  latest: Job | null;
}

// A local walkthrough is separate from the activity log and never calls the server.
const example: ToolStep[] = [
  ["read", "memory/wiki/book.md", "The draft is due in March. The target is 80,000 words."],
  ["list", "chapters", "01-arrival.md\n02-signal.md\n03-orbit.md"],
  ["read", "chapters/01-arrival.md", "The ship arrived before dawn.\nNo lights.\nNo signal."],
  [
    "read",
    "chapters/02-signal.md",
    "No one had expected an answer.\nThe station receiver clicked, then went quiet.\nA second click.\nThen a voice.",
  ],
  ["read", "chapters/03-orbit.md", "It took six days to reach the station.\nThey arrived in silence."],
  ["shell", "wc -w chapters/*.md", "12,400  arrival\n14,200  signal\n11,600  orbit\n38,200  total"],
  ["write", "progress.md", "Wrote progress.md."],
  ["read", "progress.md", "1\t# Draft progress\n2\t38,200 of 80,000 words drafted. 41,800 words remaining."],
].map(([name, subject, result]) => ({
  name,
  arguments: JSON.stringify(
    name === "shell"
      ? { command: subject }
      : name === "write"
        ? { path: subject, content: "# Draft progress\n38,200 of 80,000 words drafted. 41,800 words remaining." }
        : { path: subject },
  ),
  answer: "act",
  outcome: "ok",
  result,
  durationMs: 0,
}));
const statuses = { ok: "Completed", waiting: "Approval required", failed: "Failed" };

export function Studio({
  initialStep,
  request,
  reply,
  steps,
  draft,
  addToDraft,
  running,
  replay,
  approval,
  onExit,
  review,
  hud,
  onPick,
  latest,
}: Props) {
  const [end, setEnd] = useState<PageEnd | null>(null);
  const [exampleMode, setExample] = useState(() => new URLSearchParams(window.location.search).get("example") === "1");
  const [cursor, setCursor] = useState<number | null>(replay ? (initialStep ?? 0) : null);
  const [playing, play] = useState(
    () => !!replay && initialStep === null && !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [expanded, setExpanded] = useState(false);
  const [building, setBuilding] = useState(false);
  const [compact, setCompact] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const sample = exampleMode && !running && !approval && !replay && !hud;
  const recorded =
    replay ?? (!running && !hud && (!steps.length || (!running && (latest?.unprompted || latest?.notice))) ? latest : null);
  const picked = hud?.step;
  const pending =
    approval && !running && !replay
      ? {
          name: approval.tool,
          arguments: approval.arguments,
          outcome: "waiting" as const,
          answer: approval.kind,
          durationMs: 0,
          result: "",
        }
      : null;
  const all = useMemo(
    () => (sample ? example : recorded ? recorded.steps.map((s) => ({ ...s, durationMs: 0 })) : steps),
    [sample, recorded, steps],
  );
  const matched = pending
    ? all.findIndex((s) => s.outcome === "waiting" && s.name === pending.name && s.arguments === pending.arguments)
    : -1;
  const timeline = pending && matched < 0 ? [pending] : all;
  const last = timeline.length - 1;
  const opening = pending
    ? undefined
    : sample
      ? "Check my draft against my word count goal. Save the result in progress.md."
      : recorded
        ? recorded.reason || recorded.message || undefined
        : request;
  const ending = pending
    ? undefined
    : sample
      ? "You’re at 38,200 of 80,000 words. I saved the count in progress.md and checked it."
      : recorded
        ? recorded.reply || undefined
        : reply;
  const owner = recorded?.unprompted ? "Wake-up" : recorded?.notice ? "Decision" : "You";
  const boundary = end === "request" ? opening : end === "reply" ? ending : undefined;
  const at = pending
    ? Math.min(last, cursor ?? Math.max(0, matched))
    : Math.min(last, (!sample && !replay ? picked : null) ?? cursor ?? last);
  const step = timeline[at];
  const station = step ? stationFor(step) : "Desk";
  const caption = step ? stepWords(step) : null;
  const outcome = step ? (step.outcome === "waiting" && !pending ? "Requested approval" : statuses[step.outcome]) : null;
  const result = step ? withoutLabel(step.result).trim() : "";
  const title =
    step && caption
      ? step.outcome === "waiting" || step.name === "shell"
        ? caption.cmd
        : caption.title
      : running
        ? "Reading your message"
        : "Build a task";
  const exit = () => {
    setEnd(null);
    play(false);
    setExample(false);
    setCursor(null);
    onExit();
  };
  useEffect(() => {
    setEnd(null);
    if (!replay) setCursor(null);
    if (running || approval) {
      setBuilding(false);
      setCompact(false);
      setExample(false);
      play(false);
      dialog.current?.close();
    }
  }, [running, approval?.id]);
  useEffect(() => {
    if (!playing) return;
    if (at >= last) {
      play(false);
      return;
    }
    const timer = setTimeout(() => setCursor(at + 1), 1800);
    return () => clearTimeout(timer);
  }, [playing, at, last]);
  useEffect(() => {
    const el = strip.current;
    const current = el?.querySelector<HTMLElement>('[aria-current="step"]');
    if (el && current) el.scrollLeft = current.offsetLeft - (el.clientWidth - current.offsetWidth) / 2;
  }, [at, compact]);
  const focus = (i: number) => {
    setEnd(null);
    play(false);
    if (pending && !expanded) {
      review();
      return;
    }
    if (hud && !pending && !sample && !replay) {
      onPick(i);
      return;
    }
    setCursor(i === last ? null : i);
  };
  useEffect(() => {
    if (hud) {
      setBuilding(false);
      setCompact(false);
      setEnd(null);
      play(false);
      setExample(false);
      setCursor(null);
    }
  }, [hud]);
  useEffect(() => {
    if (!sample && !replay && !steps.length) {
      setCursor(null);
      setEnd(null);
    }
  }, [recorded?.job]);
  const jobLabel = replay
    ? "Job replay"
    : sample
      ? "Example · Check a draft"
      : pending
        ? "Needs approval"
        : running
          ? recorded?.ended
            ? "Recent work"
            : "Live workspace"
          : recorded && step
            ? recorded.ended
              ? "Earlier work · " +
                new Date(recorded.started).toLocaleString([], {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: false,
                })
              : "Active job"
            : "Workspace";
  const canBuild = step && !running && !pending && !sample && !replay && !hud && (!recorded || recorded.ended);
  const showPrompts = canBuild && building;
  const info =
    !step || showPrompts ? (
      <Prompts draft={draft} running={running} add={addToDraft} />
    ) : (
      <>
        <div className="run-info">
          <RunView
            steps={timeline.slice(0, at + 1)}
            at={at}
            select={focus}
            add={sample || pending || expanded ? undefined : addToDraft}
            reply={at === last ? ending : undefined}
            compact
          >
            <RunMap
              steps={timeline}
              at={at}
              focus={focus}
              request={opening}
              reply={at === last ? ending : undefined}
              end={end}
              owner={owner}
              showEnd={(page) => {
                play(false);
                setEnd(page);
              }}
            />
          </RunView>
          {boundary ? (
            <article className="surface">
              <header>
                <div>
                  <h3>{end === "request" ? owner : "Homunculus"}</h3>
                  <small>{end === "request" ? "Request" : "Reply"}</small>
                </div>
                <button className="text-action" onClick={() => setEnd(null)}>
                  Back to step {at + 1}
                </button>
              </header>
              <div className="sheet-body">
                <p className="message-inspect">{boundary}</p>
              </div>
            </article>
          ) : (
            <WorkSurface
              key={(recorded?.job ?? "current") + ":" + at}
              step={step}
              title={title}
              outcome={outcome || ""}
              add={sample || pending || hud || expanded ? undefined : addToDraft}
            />
          )}
        </div>
      </>
    );
  return (
    <section className="studio panel" data-compact={compact} aria-label="Workspace" data-station={station}>
      <div className="panel-head">
        <h2>{showPrompts ? "New task" : jobLabel}</h2>
        {step && last > 0 && !showPrompts && (
          <span className="run-total">
            {at + 1} / {last + 1}
          </span>
        )}
        {canBuild && (
          <button
            className="text-action"
            style={{ marginLeft: "auto" }}
            onClick={() => {
              play(false);
              setCompact(false);
              setBuilding(!building);
            }}
          >
            {showPrompts ? "Back to work" : "New task"}
          </button>
        )}
        {replay || sample ? (
          <button className="text-action" onClick={exit}>
            Exit {sample ? "example" : "replay"}
          </button>
        ) : (
          step &&
          !showPrompts && (
            <button className="text-action" aria-expanded={!compact} onClick={() => setCompact(!compact)}>
              {compact ? "Show overview" : "Hide overview"}
            </button>
          )
        )}
      </div>
      {info}
      {!showPrompts && (
        <div className="checkpoints">
          {step && !pending && last > 0 ? (
            <div className="scrub">
              <input
                type="range"
                aria-label="Scrub recorded steps"
                min={1}
                max={last + 1}
                value={at + 1}
                aria-valuetext={"Step " + (at + 1) + " of " + (last + 1) + ", " + title}
                onChange={(e) => focus(Number(e.currentTarget.value) - 1)}
                style={{ "--progress": (at * 100) / last + "%" } as React.CSSProperties}
              />
              <div ref={strip} className="rail-steps" aria-label="Recorded steps">
                <i className="cursor" aria-hidden="true" style={{ transform: "translateX(" + at * 46 + "px)" }} />
                {timeline.map((s, i) => (
                  <button
                    key={i}
                    aria-current={i === at ? "step" : undefined}
                    title={stepWords(s).title}
                    aria-label={`Checkpoint ${i + 1}, ${stepWords(s).title}`}
                    data-outcome={s.outcome}
                    onClick={() => focus(i)}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <span className="idle-line">
              {pending ? "Waiting for you" : running ? "In progress" : step ? null : "Explore a recorded example"}
            </span>
          )}
          {pending ? (
            <button className="text-action" onClick={review}>
              Review
            </button>
          ) : (
            !running &&
            !hud &&
            (!step || sample || replay || last > 0) && (
              <button
                className="text-action"
                onClick={() => {
                  setEnd(null);
                  if (!step) {
                    setExample(true);
                    setCompact(false);
                  }
                  if (at >= last) setCursor(0);
                  play(!playing);
                }}
              >
                {!step ? "▷  Play example" : playing ? "Pause" : at === last ? "↻  Replay" : "▷  Play"}
              </button>
            )
          )}
          {step && (
            <button
              className="text-action"
              onClick={() => {
                play(false);
                setExpanded(true);
                dialog.current?.showModal();
              }}
            >
              Expand
            </button>
          )}
        </div>
      )}
      <dialog
        aria-label="Step details"
        onClose={() => {
          setExpanded(false);
          if (pending) setCursor(null);
        }}
        ref={dialog}
        className="expanded"
      >
        <div className="panel-head">
          <h2>{jobLabel}</h2>
          <button className="text-action" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        {expanded && info}
        {step && !boundary && (
          <details className="raw-call">
            <summary>Tool arguments and result</summary>
            <pre>{step.arguments}</pre>
            <pre>{result}</pre>
          </details>
        )}
        {step && (
          <div className="expanded-foot">
            <span>
              Step {at + 1} of {timeline.length}
            </span>
            <button className="text-action" disabled={at === 0} onClick={() => focus(at - 1)}>
              Previous
            </button>
            <button className="text-action" disabled={at === last} onClick={() => focus(at + 1)}>
              Next
            </button>
          </div>
        )}
      </dialog>
    </section>
  );
}
