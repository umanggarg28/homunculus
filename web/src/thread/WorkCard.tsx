import { SymbolFor, stationFor } from "@/studio/Station";
import type { ToolStep } from "@/lib/toolSteps";
import { seconds, stepWords, workTag } from "./steps";

interface WorkCardProps {
  steps: ToolStep[];
  /** True while the turn these steps belong to is still running. */
  running: boolean;
  /** The step open in the live view, if any. */
  open: number | null;
  onOpen: (step: number | null) => void;
}

const two = (n: number) => String(n).padStart(2, "0");

/** A step opens the corresponding terminal output and workspace checkpoint. */
export function WorkCard({ steps, running, open, onOpen }: WorkCardProps) {
  if (!running && steps.length === 1 && steps[0].outcome === "ok") {
    const w = stepWords(steps[0]);
    return (
      <button type="button" className="single-action" onClick={() => onOpen(0)}>
        <SymbolFor name={stationFor(steps[0])} />
        <span>{steps[0].name === "shell" ? w.cmd : w.title}</span>
        <span>Action log ↗</span>
      </button>
    );
  }
  const tag = workTag(steps, running);
  return (
    <div className="work" id="work">
      <div className="work-head">
        <span className={`tag tag--${tag.tone}`}>{tag.text}</span>
        <button type="button" className="linkbtn" onClick={() => onOpen(null)}>
          {running ? "Open live view" : "Action log"}
        </button>
      </div>
      <ol className="steps">
        {steps.map((step, k) => {
          const w = stepWords(step);
          const latest = running && k === steps.length - 1;
          const cls = [
            "step",
            latest ? "is-now" : step.outcome === "failed" ? "is-bad" : step.outcome === "waiting" ? "is-wait" : "",
            open === k ? "is-open" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <li key={k}>
              <button
                type="button"
                className={cls}
                data-step={k}
                aria-label={`Step ${k + 1}, ${w.title}. Open the action log.`}
                onClick={() => onOpen(k)}
              >
                <span className="step-n">
                  <SymbolFor name={stationFor(step)} />
                  {two(k + 1)}
                </span>
                <span className="step-body">
                  <span className="step-title">{w.title}</span>
                  {w.cmd.toLowerCase() !== w.title.toLowerCase() && <span className="step-cmd">{w.cmd}</span>}
                  {w.why && <span className="step-why">{w.why}</span>}
                </span>
                <span className="step-s">{seconds(step.durationMs)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
