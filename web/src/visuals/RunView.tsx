import { Sequence } from "./Sequence";
import { useMemo, useState, type ReactNode } from "react";
import { Search, Globe2, ArrowUpRight, ChevronRight } from "lucide-react";
import { type ToolStep } from "@/lib/toolSteps";
import { gridFor, outline, parseGrid, sourcesFor } from "./model";
import { GridView } from "./GridView";
import { stepWords } from "@/logbook/Evidence";

interface Props {
  steps: ToolStep[];
  at: number;
  select: (i: number) => void;
  reply?: string;
  add?: (s: string) => void;
  children: ReactNode;
  compact?: boolean;
  row?: number;
  setRow?: (n: number) => void;
}
function Sources({
  network,
  at,
  select,
  add,
}: {
  network: ReturnType<typeof sourcesFor>;
  at: number;
  select: Props["select"];
  add?: Props["add"];
}) {
  const { queries, sources } = network;
  const related = sources.filter((s) => s.reads.includes(at) || s.queries.includes(at) || s.failed.includes(at));
  const [query, pick] = useState<number | null>(null);
  const grouped = queries.size > 1 || sources.some((s) => !s.queries.length);
  const subset =
    !grouped || query == null || !queries.has(query) ? sources : sources.filter((s) => s.queries.includes(query));
  return (
    <div className="viz-research">
      <div className="viz-controls">
        {grouped && queries.size > 0 && (
          <button aria-pressed={query == null} onClick={() => pick(null)}>
            All sources · {sources.length}
          </button>
        )}
        {Array.from(queries, ([i, q]) => (
          <button
            key={i}
            aria-pressed={grouped ? query === i : at === i}
            onClick={() => {
              pick(i);
              select(i);
            }}
          >
            <Search />
            {grouped ? q : "Search · " + q}
          </button>
        ))}
      </div>
      <div className="viz-scroll viz-network">
        {subset.map((s) => {
          const hits = [...s.reads, ...s.failed].sort((a, b) => a - b);
          const target = hits.at(-1) ?? s.queries[0];
          return (
            <div className="viz-source" key={s.url} data-related={related.includes(s)}>
              {grouped && (
                <div className="viz-queries">
                  {s.queries.map((i) => (
                    <button key={i} aria-pressed={at === i} onClick={() => select(i)} title={queries.get(i)}>
                      Search · {String(i + 1).padStart(2, "0")}
                    </button>
                  ))}
                </div>
              )}
              <button className="viz-site" onClick={() => select(target)} title={s.url}>
                <Globe2 />
                <span>
                  <strong>{s.domain}</strong>
                  <small>{s.title}</small>
                </span>
              </button>
              <div className="viz-reads">
                {hits.map((i) => (
                  <button key={i} onClick={() => select(i)} aria-pressed={i === at} data-failed={s.failed.includes(i)}>
                    <ChevronRight />
                    {s.failed.includes(i) ? "Failed" : "Opened"} · {String(i + 1).padStart(2, "0")}
                  </button>
                ))}
              </div>
              {!hits.length && <small>Not opened</small>}{" "}
              {add && (
                <button title="Add URL to draft" aria-label={"Reference " + s.domain} onClick={() => add(s.url)}>
                  <ArrowUpRight />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
export function RunView({ steps, at, select, add, children, reply, compact, row, setRow }: Props) {
  const step = steps[at];
  const data = useMemo(() => gridFor(step), [step]);
  const answer = useMemo(() => (reply ? parseGrid(reply, "Reply") : undefined), [reply]);
  const network = useMemo(() => sourcesFor(steps), [steps]);
  const { project, agents, hasCode } = useMemo(() => outline(steps), [steps]);
  const [choice, setChoice] = useState("");
  const views = new Map<string, ReactNode>();
  if (data)
    views.set(
      "Data",
      <GridView
        key={"step" + at + data.origin}
        data={data}
        current={row}
        change={setRow}
        add={setRow ? undefined : add}
        compact={compact}
      />,
    );
  if (answer) views.set("Reply", <GridView key="reply" data={answer} add={add} compact={compact} />);
  if (network.sources.length) views.set("Sources", <Sources network={network} at={at} select={select} add={add} />);
  if (agents.size) views.set("Agents", <Sequence agents={agents} steps={steps} at={at} select={select} />);
  if (project.length && (hasCode || project.length >= 2 || step?.name === "list"))
    views.set("Project", <Sequence steps={steps} at={at} select={select} indices={project} />);
  if (step && (project.length !== steps.length || compact))
    views.set(
      "Actions",
      <div className="viz-scroll viz-actions">
        {steps.map((s, i) => (
          <button key={i} aria-pressed={i === at} data-failed={s.outcome === "failed"} onClick={() => select(i)}>
            <small>{i + 1}</small>
            <strong>{stepWords(s).title}</strong>
            <span>{s.outcome === "waiting" ? "Requested" : s.outcome}</span>
          </button>
        ))}
      </div>,
    );
  if (children) views.set("Inspect", children);
  const preferred = compact
    ? "Inspect"
    : data
      ? "Data"
      : !step
        ? "Reply"
        : step.name.startsWith("web_")
          ? "Sources"
          : Array.from(agents.values()).some((ids) => ids.includes(at))
            ? "Agents"
            : !project.includes(at)
              ? "Actions"
              : hasCode || step.name === "list"
                ? "Project"
                : "Inspect";
  const view = views.has(choice) ? choice : views.has(preferred) ? preferred : views.has("Inspect") ? "Inspect" : "Actions";
  if (!views.size) return null;
  return (
    <section className="viz" aria-label="Visualizations">
      {views.size > 1 && (
        <div role="group" aria-label="View result as" className="viz-switch">
          {Array.from(views.keys(), (name) => (
            <button key={name} aria-pressed={name === view} onClick={() => setChoice(name)}>
              {name === "Reply" ? "Reply data" : name === "Inspect" ? "Preview" : name}
            </button>
          ))}
        </div>
      )}
      {view === "Reply" && <small className="viz-origin">From the agent’s reply</small>}
      {views.get(view)}
    </section>
  );
}
