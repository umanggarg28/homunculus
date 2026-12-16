import { earlierReply, repeatTitle } from "./duplicates";
import { Link } from "react-router-dom";
import { useMemo } from "react";
import type { Job } from "@/lib/api";
import { stepWords } from "@/logbook/Evidence";
import { projectRun } from "@/studio/resources";

const when = (time: string) =>
  new Date(time).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const subject = (job: Job) =>
  job.unprompted ? job.reason || "On its own" : job.notice ? "Your decision" : job.message || "Conversation";
interface Props {
  jobs: Job[];
  visible: Job[];
  autonomous: boolean;
  setAutonomous: (v: boolean) => void;
  query: string;
  selected: string | null;
  select: (id: string) => void;
  replay: (job: Job, index: number) => void;
}
function Stack({ steps }: { steps: Job["steps"] }) {
  return (
    <svg aria-hidden="true" className="run-stack" viewBox="0 0 90 92">
      {!steps.length && <path d="M7 69 39 53 83 75 51 91Z" fill="none" stroke="currentColor" strokeDasharray="3 3" />}
      {steps.map((s, i) => (
        <g key={i} transform={`translate(0 ${-i * 8})`} data-result={s.outcome}>
          <path d="M7 65v4l44 22 32-16v-4Z" fill="currentColor" opacity=".48" />
          <path d="M7 65 39 49 83 71 51 87Z" fill="currentColor" stroke="var(--surface)" strokeLinejoin="round" />
        </g>
      ))}
    </svg>
  );
}

export function History({ jobs, visible, autonomous, setAutonomous, query, selected, select, replay }: Props) {
  const runs = useMemo(() => visible.slice().reverse(), [visible]);
  const layered = runs.length <= 10 && runs.every((r) => r.steps.length <= 7);
  const index = selected ? runs.findIndex((r) => r.job === selected) : -1;
  const at = index < 0 ? runs.length - 1 : index;
  const job = runs[at];
  const repeated = earlierReply(job, jobs);
  const steps = useMemo(() => job?.steps.map((s) => ({ ...s, durationMs: 0 })) ?? [], [job]);
  const targets = useMemo(() => projectRun(steps, steps.length - 1).resources, [steps]);
  const changes = steps.filter((s) => s.outcome === "ok" && ["write", "edit", "rename", "delete"].includes(s.name)).length;
  return (
    <section className="studio panel archive" aria-label="Job history">
      <div className="panel-head">
        <h2>Run history</h2>
        <button className="text-action" aria-pressed={autonomous} onClick={() => setAutonomous(!autonomous)}>
          {autonomous ? "Show all runs" : "On its own"}
        </button>
      </div>
      {job ? (
        <>
          <div className="chronology">
            <div className="atlas-caption">
              <span>{when(job.started)}</span>
              {at + 1} / {runs.length}
            </div>
            <h3>{subject(job)}</h3>
            <div className="history-label">Actions per run</div>
            <div className="activity-tape" role="group" aria-label="Runs in chronological order">
              {runs.map((run, i) => (
                <button
                  type="button"
                  key={run.job}
                  title={subject(run)}
                  aria-label={
                    when(run.started) +
                    ", " +
                    subject(run) +
                    ", " +
                    run.steps.length +
                    (run.steps.length === 1 ? " action" : " actions")
                  }
                  aria-pressed={at === i}
                  onClick={() => select(run.job)}
                >
                  <span>{run.steps.length}</span>
                  {layered ? (
                    <Stack steps={run.steps} />
                  ) : (
                    <i className="ticks">
                      {run.steps
                        .slice(0, 12)
                        .reverse()
                        .map((step, k) => (
                          <i key={k} data-result={step.outcome} />
                        ))}
                    </i>
                  )}
                  <time>
                    {new Date(run.started).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}
                  </time>
                </button>
              ))}
            </div>
          </div>
          <article className="record">
            <header>
              <h3>
                {repeated
                  ? repeatTitle(job.message)
                  : job.reply
                    ? "Reply"
                    : job.error
                      ? "Error"
                      : job.ended
                        ? "Run details"
                        : "In progress"}
              </h3>
              <Link className="history-open" to={"/?view=logbook&run=" + encodeURIComponent(job.job)}>
                Open run ↗
              </Link>
              {steps.length > 0 && job.ended && (
                <button className="text-action" onClick={() => replay(job, 0)}>
                  Replay run ↗
                </button>
              )}
            </header>
            {steps.length > 0 && (
              <p className="record-facts">
                {steps.length} {steps.length === 1 ? "action" : "actions"} · {targets.length}{" "}
                {targets.length === 1 ? "resource" : "resources"} · {changes} file {changes === 1 ? "change" : "changes"}
              </p>
            )}
            {repeated && (
              <Link className="repeat-link" to={"/?view=logbook&run=" + encodeURIComponent(repeated.job)}>
                No tools used · View matching reply from {when(repeated.started)} ↗
              </Link>
            )}
            {job.reply && (
              <p className="record-reply" data-duplicate={!!repeated} data-long={job.reply.length > 350}>
                {job.reply}
              </p>
            )}
            {job.error && <p className="ask-error">{job.error}</p>}
            {steps.map((step, i) => (
              <button className="record-step" key={i} disabled={!job.ended} onClick={() => replay(job, i)}>
                <span>{String(i + 1).padStart(2, "0")}</span>
                {stepWords(step).title}
                <small>{step.outcome === "ok" ? "Inspect ↗" : step.outcome}</small>
              </button>
            ))}
          </article>
        </>
      ) : (
        <p className="record-empty">
          {query
            ? "No runs match your search."
            : autonomous
              ? "No recent autonomous runs."
              : "Your first conversation will appear here."}
        </p>
      )}
    </section>
  );
}
