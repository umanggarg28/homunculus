import { useLayoutEffect, useRef } from "react";
import { FileCode2, Folder, Terminal, Users, FilePenLine } from "lucide-react";
import { subject, stepWords } from "@/logbook/Evidence";
import type { ToolStep } from "@/lib/toolSteps";
import { argsOf } from "./model";

interface Props {
  steps: ToolStep[];
  at: number;
  select: (i: number) => void;
  indices?: number[];
  agents?: Map<string, number[]>;
}
function description(s: ToolStep) {
  const args = argsOf(s);
  if (s.name === "shell") {
    const exit = s.result.match(/\[exit code (-?\d+)\]\s*$/)?.[1];
    const tests = s.result.match(/\b\d+ (?:passed|failed|skipped)\b/g)?.join(" · ");
    return [tests, exit != null ? "Exit " + exit : undefined].filter(Boolean).join(" · ") || s.outcome;
  }
  if (s.name === "edit" && s.outcome === "ok" && args.old != null && args.new != null)
    return "−" + args.old.split("\n").length + " +" + args.new.split("\n").length + " lines";
  return s.outcome === "ok" ? "Completed" : s.outcome === "waiting" ? "Requested" : "Failed";
}

export function Sequence({ steps, at, select, indices, agents }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const lanes = agents || new Map<string, number[]>();
  if (indices)
    for (const i of indices) {
      const name = steps[i].name === "shell" ? "Commands" : subject(steps[i]);
      if (!lanes.has(name)) lanes.set(name, []);
      lanes.get(name)!.push(i);
    }
  const order = Array.from(lanes.values())
    .flat()
    .sort((a, b) => a - b);
  const columns = "1.45fr repeat(" + order.length + ",1fr)";
  const rows = new Map<number, number>();
  Array.from(lanes.values()).forEach((ids, n) => ids.forEach((i) => rows.set(i, n)));
  // The line joins adjacent actions in recorded order, without implying a dependency.
  const paths = order.slice(1).map((i, k) => {
    const previous = order[k];
    if (i !== previous + 1) return null;
    const x = 1.95 + k,
      y = rows.get(previous)! + 0.5,
      end = rows.get(i)! + 0.5;
    return (
      <path
        key={i}
        d={`M${x} ${y} C${x + 0.85} ${y} ${x + 0.15} ${end} ${x + 1} ${end}`}
        fill="none"
        vectorEffect="non-scaling-stroke"
        stroke={at === i || at === previous ? "var(--signal)" : "var(--edge)"}
        strokeWidth="1.5"
      />
    );
  });
  useLayoutEffect(() => {
    const scroller = ref.current;
    const selected = scroller?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!scroller || !selected) return;
    const dx = selected.getBoundingClientRect().left - scroller.getBoundingClientRect().left;
    if (dx < 110 || dx + selected.offsetWidth > scroller.clientWidth)
      scroller.scrollLeft += dx - scroller.clientWidth * 0.57;
  }, [at, order.length]);
  const s = steps[at];
  return (
    <div className="viz-sequence">
      <div className="viz-scroll" ref={ref}>
        <div style={{ minWidth: (order.length + 1.45) * 92 }}>
          <div className="viz-ruler" style={{ gridTemplateColumns: columns }}>
            <span>{agents ? "Agent" : "Resource"}</span>
            {order.map((i) => (
              <span key={i} data-active={i === at}>
                {String(i + 1).padStart(2, "0")}
              </span>
            ))}
          </div>
          <div className="viz-order">
            <svg aria-hidden="true" viewBox={`0 0 ${order.length + 1.45} ${lanes.size}`} preserveAspectRatio="none">
              {paths}
            </svg>
            {Array.from(lanes, ([name, list]) => {
              const last = steps[list.at(-1)!];
              const Icon = agents
                ? Users
                : last.name === "shell"
                  ? Terminal
                  : last.name === "list"
                    ? Folder
                    : ["write", "edit"].includes(last.name)
                      ? FilePenLine
                      : FileCode2;
              return (
                <div className="viz-track" key={name} style={{ gridTemplateColumns: columns }}>
                  <span title={name}>
                    <Icon />
                    <strong>{name}</strong>
                  </span>
                  {list.map((i) => {
                    const step = steps[i],
                      args = argsOf(step);
                    const label = agents
                      ? args.task || args.instruction || step.name
                      : step.name === "shell"
                        ? args.command || "Command"
                        : step.outcome === "ok"
                          ? (
                              {
                                read: "Read",
                                write: "Wrote",
                                edit: "Edited",
                                list: "Listed",
                                delete: "Deleted",
                                rename: "Renamed",
                                search: "Searched",
                              } as Record<string, string>
                            )[step.name] || step.name
                          : step.name;
                    return (
                      <button
                        key={i}
                        style={{ gridColumn: order.indexOf(i) + 2, gridRow: 1 }}
                        title={stepWords(step).title + " · " + description(step)}
                        aria-label={"Action " + (i + 1) + " · " + stepWords(step).title}
                        aria-pressed={i === at}
                        data-failed={step.outcome === "failed"}
                        onClick={() => select(i)}
                      >
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {order.includes(at) && (
        <div className="viz-event" data-output={agents ? "agent" : s.name}>
          <strong>{s.name === "shell" ? "Terminal" : agents ? subject(s) : stepWords(s).title}</strong>
          <span data-failed={s.outcome === "failed"}>{description(s)}</span>
        </div>
      )}
    </div>
  );
}
