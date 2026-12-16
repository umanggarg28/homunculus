import { useMemo } from "react";
import type { ToolStep } from "@/lib/toolSteps";
import { projectRun } from "./resources";
import { FileSnapshot } from "@/logbook/Evidence";
import { FileText, MessagesSquare, Terminal, Globe2, FolderOpen } from "lucide-react";
interface Peak {
  name: string;
  detail: string;
  title?: string;
  weight: number;
  endpoint?: boolean;
}

export type PageEnd = "request" | "reply";
interface Props {
  steps: ToolStep[];
  at: number;
  focus: (step: number) => void;
  request?: string;
  reply?: string;
  end: PageEnd | null;
  showEnd: (target: PageEnd) => void;
  owner: string;
}

export function RunMap({ steps, at, focus, request, reply, end, showEnd, owner }: Props) {
  const { resources, sequence } = useMemo(() => projectRun(steps, at), [steps, at]);
  const active = sequence[at];
  const seen = new Set(resources.map((r) => r.name));
  const peaks: Peak[] = resources.map(({ name, entries, station, visits, deleted }) => {
    const last = steps[visits[visits.length - 1]];
    const label =
      station === "Terminal" || station === "Web" || steps[visits[0]].name === "search"
        ? name
        : name.split("/").pop() || name;
    const opened = entries.filter((entry) =>
      seen.has((name === "Workspace" ? "" : name + "/") + entry.replace(/\/$/, "")),
    ).length;
    const lines = last.result ? last.result.split("\n").length : 0;
    const detail =
      last.outcome === "failed"
        ? "Failed"
        : last.outcome === "waiting"
          ? "Held"
          : deleted
            ? "Deleted"
            : entries.length
              ? opened + " / " + entries.length + " visited"
              : visits.length > 1
                ? visits.length + " steps"
                : last.name === "read"
                  ? "Read · " + lines + (lines === 1 ? " line" : " lines")
                  : last.name;
    return { name: label, detail, weight: visits.length, title: name + " · steps " + visits.map((v) => v + 1).join(", ") };
  });
  // The path records order of observation, never a guessed dependency.
  const offset = request ? 1 : 0;
  if (request) {
    peaks.unshift({ name: owner, detail: "Request", weight: 0, title: request, endpoint: true });
  }
  if (reply) {
    peaks.push({ name: "Homunculus", detail: "Reply", weight: 0, title: reply, endpoint: true });
  }
  const selected = end === "request" && request ? 0 : end === "reply" && reply ? peaks.length - 1 : active + offset;
  const choose = (index: number) => {
    if (index === 0 && request) return showEnd("request");
    if (index === peaks.length - 1 && reply) return showEnd("reply");
    const id = index - offset;
    const visits = resources[id].visits;
    focus(visits[!end && id === active && visits.length > 1 ? visits.length - 2 : visits.length - 1]);
  };
  return (
    <div className="run-folders" role="group" aria-label="Work in order of first use">
      {peaks.map((p, index) => {
        const res = resources[index - offset],
          step = steps[res?.visits.at(-1) ?? -1];
        const Icon = p.endpoint
          ? MessagesSquare
          : step?.name === "shell"
            ? Terminal
            : step?.name.startsWith("web_")
              ? Globe2
              : step?.name === "list"
                ? FolderOpen
                : FileText;
        return (
          <button
            key={index}
            title={p.title}
            className="target"
            onClick={() => choose(index)}
            aria-current={selected === index}
          >
            {step && ["read", "write", "edit"].includes(step.name) && step.outcome === "ok" ? (
              <FileSnapshot step={step} />
            ) : (
              <Icon />
            )}
            <strong>{p.name}</strong>
            <small>{p.detail}</small>
          </button>
        );
      })}
    </div>
  );
}
