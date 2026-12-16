import { FileText, FilePenLine, FolderOpen, Search, Terminal, CircleAlert, Hourglass, Activity } from "lucide-react";

import type { ToolStep } from "@/lib/toolSteps";
import type { Approval, Job } from "@/lib/api";
import { subject, stepWords } from "./Evidence";

const changes = new Set(["write", "edit", "rename", "delete"]);
const glyph = (s: ToolStep) => {
  if (s.outcome === "failed") return CircleAlert;
  if (s.outcome === "waiting") return Hourglass;
  if (changes.has(s.name)) return FilePenLine;
  return (
    ({ read: FileText, list: FolderOpen, search: Search, shell: Terminal } as Record<string, typeof Activity>)[s.name] ||
    Activity
  );
};

export function RunSummary({
  steps,
  at,
  inspect,
  preview,
  job,
  approvals,
}: {
  steps: ToolStep[];
  at: number;
  inspect: (i: number) => void;
  preview: (i: number | null) => void;
  job: Job | null;
  approvals: Approval[];
}) {
  const files = new Set<string>();
  const effects: string[] = [];
  const failures: number[] = [];
  let requested = 0,
    pending = 0,
    other = 0;
  steps.forEach((s, i) => {
    if (s.outcome === "failed") failures.push(i);
    else if (s.outcome === "waiting") {
      // An archived request can have been resolved in a later run.
      const approval = approvals.find((a) => a.id === job?.steps[i].request);
      if (approval?.status === "pending") pending++;
      else requested++;
    } else if (s.name === "read") files.add(subject(s));
    else if (changes.has(s.name)) effects.push(stepWords(s).title);
    else other++;
  });
  const facts = [
    files.size && "Read " + files.size + (files.size === 1 ? " file" : " files"),
    ...effects,
    other && other + (other === 1 ? " other action" : " other actions"),
    requested && requested + (requested === 1 ? " approval request" : " approval requests"),
    pending && pending + " awaiting approval",
  ].filter(Boolean);
  return (
    <div className="lb-overview">
      {failures.length ? (
        failures.map((i) => (
          <button key={i} data-action={i} data-failed="true" className="lb-summary" onClick={() => inspect(i)}>
            {steps[i].name === "read" ? "Failed to read " + subject(steps[i]) : stepWords(steps[i]).title}
            <span>Inspect ↗</span>
          </button>
        ))
      ) : (
        <p>{facts.join(" · ")}</p>
      )}
      <div role="group" aria-label="Actions in order">
        {steps.map((s, i) => {
          const Icon = glyph(s);
          const title = "Action " + (i + 1) + " · " + stepWords(s).title;
          return (
            <button
              key={i}
              aria-label={title}
              title={title}
              data-outcome={s.outcome}
              aria-current={i === at ? "step" : undefined}
              onMouseEnter={() => preview(i)}
              onFocus={() => preview(i)}
              onBlur={() => preview(null)}
              onMouseLeave={() => preview(null)}
              onClick={() => inspect(i)}
            >
              <Icon />
              {String(i + 1).padStart(2, "0")}
            </button>
          );
        })}
      </div>
    </div>
  );
}
