import { gridFor, mentionedRecord, argsOf, parseGrid, exampleTable } from "@/visuals/model";
import { useId, useState, type ReactNode } from "react";
import { argumentPairs, type ToolStep } from "@/lib/toolSteps";
import { withoutLabel } from "@/lib/outside";
import { seriesFor } from "@/studio/series";
import { projectRun } from "@/studio/resources";
import { stepWords as describe } from "@/thread/steps";

// An action in history records a request. Only the approvals feed knows whether it still needs a decision.
export function stepWords(s: ToolStep) {
  if (s.outcome === "ok") {
    const args = argsOf(s);
    const agent = args.agent_id || args.worker_id || args.agent;
    if (agent) return { ...describe(s), title: agent + " · " + (args.task || args.instruction || s.name) };
    if (s.name === "web_search") return { ...describe(s), title: "Searched for “" + args.query + "”" };
    if (s.name === "web_fetch")
      return { ...describe(s), title: "Read " + (args.url?.split("/")[2] || args.url || "web page") };
    if (s.name === "shell") return { ...describe(s), title: "Ran " + args.command };
  }
  if (s.outcome !== "waiting") return describe(s);
  return { ...describe(s), title: "Approval requested · " + s.name, why: null };
}
export const outcomeLabel = (s: ToolStep) =>
  s.outcome === "ok" ? s.name : s.outcome === "waiting" ? "requested" : s.outcome;

export function subject(step: ToolStep) {
  const args = Object.fromEntries(argumentPairs(step.arguments));
  if (args.agent_id || args.worker_id) return args.agent_id || args.worker_id;
  if (step.name === "search") return args.text || args.query || step.name;
  if (step.name === "rename" && step.outcome === "ok" && args.to) return args.to;
  return args.path === "." ? "Workspace" : args.path || args.command || args.url || args.query || step.name;
}

function body(step: ToolStep) {
  if (step.outcome === "waiting") return step.arguments;
  if (step.outcome === "ok" && step.name === "write")
    return Object.fromEntries(argumentPairs(step.arguments)).content ?? step.result;
  if (step.name === "read") return step.result.replace(/^\d+\t/gm, "");
  return withoutLabel(step.result);
}

// Only link a verbatim passage. A file being opened is not evidence for any specific claim.
export function matchReply(steps: ToolStep[], answer: string) {
  if (!answer) return [];
  const seen = new Set<string>();
  const hits: { index: number; line: number; text: string; row?: number }[] = [];
  for (const [index, s] of steps.entries()) {
    if (s.outcome !== "ok" || !["read", "web_fetch"].includes(s.name) || seen.has(subject(s))) continue;
    const chart = chartOf(s);
    const data = gridFor(s);
    if (data) {
      const ref = mentionedRecord(data, answer);
      if (ref) hits.push({ index, line: ref.row + 2, ...ref });
    } else if (chart) {
      const ref = mentionedRow(chart, answer);
      if (ref) hits.push({ index, line: ref.row + 2, ...ref });
    } else {
      const lines = body(s).split("\n");
      const line = lines.findIndex(
        (text) => text.trim().length >= 24 && !/^(#|[-+*] \[)/.test(text) && answer.includes(text),
      );
      if (line >= 0) hits.push({ index, line: line + 1, text: lines[line] });
    }
    if (hits.at(-1)?.index === index) seen.add(subject(s));
  }
  return hits.filter((m) => hits.filter((t) => t.text === m.text).length === 1);
}

export type Matches = ReturnType<typeof matchReply>;
const accentColor = "var(--signal)";
const graphite = "var(--ink-deep)";
const short = (name: string, length: number) => (name.length > length ? "…" + name.slice(1 - length) : name);

function Projection({ step, match }: { step: ToolStep; match?: string }) {
  const id = useId();
  const args = Object.fromEntries(argumentPairs(step.arguments));
  const diff = step.name === "edit" && step.outcome === "ok" && args.old != null && args.new != null;
  const text = diff ? "- " + args.old + "\n+ " + args.new : body(step);
  const lines = text.split("\n");
  const heading = lines[0]?.startsWith("# ") ? lines[0].slice(2) : subject(step);
  const snippet = lines.filter((l) => l.trim() !== "" && l !== "# " + heading);
  const rows = snippet.slice(0, match ? Math.max(12, snippet.indexOf(match) + 1) : 12).flatMap((line) => {
    const task = line.match(/^\s*[-*+] \[([ xX])\] (.+)$/);
    const shortHeading = /^#{2,6} /.test(line);
    const clean = task?.[2] ?? line.replace(/^#{2,6} /, "");
    const chunks = clean.slice(0, 650).match(/.{1,48}(?:\s|$)|.{1,48}/g) ?? [];
    return chunks.map((part, i) => ({
      part,
      task: !!task && i === 0,
      done: !!task && task[1] !== " ",
      shortHeading,
      highlight: line === match,
    }));
  });
  const first = Math.max(0, rows.findIndex((row) => row.highlight) - 8);
  const visible = rows.slice(first, first + 9);
  const tasks = snippet.filter((line) => /^[-*+] \[[ xX]\] /.test(line));
  const completed = tasks.filter((line) => /\[[xX]\]/.test(line)).length;
  return (
    <>
      <clipPath id={id}>
        <rect width="258" height="182" />
      </clipPath>
      <g clipPath={"url(#" + id + ")"}>
        <text
          x="19"
          y="34"
          fontSize="19"
          style={{ fontFamily: "var(--font-display)", fontWeight: 550, letterSpacing: "-.04em" }}
          fill={graphite}
        >
          {short(heading, 26)}
        </text>
        {!!tasks.length && (
          <g transform="translate(224 27)" fill="none" strokeWidth="2.5">
            <circle r="11" stroke="var(--edge)" />
            <circle
              r="11"
              pathLength="100"
              strokeDasharray={(100 * completed) / tasks.length + " 100"}
              stroke="var(--ink-deep)"
              transform="rotate(-90)"
            />
          </g>
        )}
        {visible.map(({ part, task, done, shortHeading, highlight }, i) => (
          <g key={i} transform={`translate(19 ${51 + i * 14})`}>
            {highlight && (
              <rect x="-2" y="-9" width={Math.min(222, part.length * 4.7 + 4)} height="13" fill="var(--selection)" />
            )}
            {task && (
              <rect y="-7" width="7" height="7" rx="1.5" stroke="var(--muted)" fill={done ? "var(--muted)" : "none"} />
            )}
            <text
              x={task ? 12 : 0}
              fontSize={shortHeading ? 10 : 8.4}
              fontWeight={shortHeading ? 650 : 460}
              textDecoration={done ? "line-through" : "none"}
              style={{ fontFamily: "var(--font-body)" }}
              fill={
                diff
                  ? part.startsWith("-")
                    ? "var(--danger)"
                    : "var(--positive)"
                  : highlight || shortHeading
                    ? graphite
                    : "var(--muted)"
              }
            >
              {part}
            </text>
          </g>
        ))}
      </g>
    </>
  );
}

function sheetInfo(step: ToolStep) {
  if (step.outcome !== "ok") return step.outcome === "failed" ? "Failed" : "Requested";
  if (step.name === "write") return "Written";
  if (step.name === "edit") return "Edited";
  const data = body(step);
  const checks = data.match(/^- \[.\] /gm);
  if (checks) return checks.length + (checks.length === 1 ? " task" : " tasks");
  const lines = data ? data.trimEnd().split("\n").length : 0;
  return lines + " " + (step.name === "list" ? "entries" : lines === 1 ? "line" : "lines");
}

export function chartOf(step: ToolStep) {
  return step.outcome === "ok" && ["write", "read"].includes(step.name) && /\.csv$/i.test(subject(step))
    ? seriesFor(body(step))
    : undefined;
}
// A label like "Week 04" locates a row. It does not verify a calculation.
function mentionedRow(chart: NonNullable<ReturnType<typeof chartOf>>, answer: string) {
  const escape = (s: string) => s.replace(/[.*+?^\x24{}()|[\]\\]/g, "\\$&");
  const candidates = chart.values.flatMap(([label], row) => {
    const pattern = new RegExp(
      "(?<![\\p{L}\\p{N}])" + escape(chart.head[0]) + "\\s+" + escape(label) + "(?![\\p{L}\\p{N}])",
      "iu",
    );
    const text = answer.match(pattern)?.[0];
    return text ? [{ row, text }] : [];
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}
export function firstRow(chart: ReturnType<typeof chartOf>, answer: string) {
  return chart ? (mentionedRow(chart, answer)?.row ?? chart.values.length - 1) : 0;
}

export function quoteProps(chart: ReturnType<typeof chartOf>, row: number, match?: Matches[number]) {
  const value = chart?.values[row];
  if (chart && value)
    return { quoteLabel: "Quote row", quoteText: chart.head[0] + " " + value[0] + ", " + chart.head[1] + " " + value[1] };
  if (match && match.row == null) return { highlight: match.text, quoteLabel: "Quote line", quoteText: match.text };
  return {};
}

export function withLine(text: string, step: ToolStep, match?: Matches[number]) {
  if (!match || match.row != null || !text.endsWith(JSON.stringify(match.text))) return text;
  const path = JSON.stringify(subject(step));
  return path + " L" + match.line + text.slice(path.length);
}
interface Props {
  lit: number | null;
  row: number;
  setRow: (i: number) => void;
  steps: ToolStep[];
  at: number;
  pick: (i: number) => void;
  expand: () => void;
  matches: ReturnType<typeof matchReply>;
}

function Plot({
  series,
  row: active,
  setRow: set,
}: Pick<Props, "row" | "setRow"> & { series: NonNullable<ReturnType<typeof seriesFor>> }) {
  const { head, values } = series;
  const id = useId();
  const max = Math.max(...values.map(([, v]) => +v)) || 1;
  const gap = 444 / values.length,
    width = Math.min(75, gap * 0.61),
    depth = Math.min(16, gap * 0.29);
  const [hover, preview] = useState<number | null>(null);
  const ix = Math.min(hover ?? active, values.length - 1);
  const [label, v] = values[ix];
  const delta = ix ? Number(v) - Number(values[ix - 1][1]) : null;
  return (
    <svg
      className="lb-diagram"
      viewBox="0 0 520 340"
      role="group"
      aria-label={head[1] + " by " + head[0]}
      onMouseLeave={() => preview(null)}
    >
      <defs>
        <linearGradient id={id} x1=".2" y1="0" x2=".8" y2="1">
          <stop stopColor="var(--chart)" />
          <stop offset="1" stopColor="var(--edge)" />
        </linearGradient>
      </defs>
      <text x="19" y="26" fontSize="14" fill="var(--muted)">
        {short(head[0], 12)} {short(label, 15)} · {short(head[1], 15)}
      </text>
      <text
        x="17"
        y="73"
        fontSize="45"
        fill={graphite}
        style={{ fontFamily: "var(--font-display)", letterSpacing: "-.06em" }}
      >
        {short(v, 11)}
      </text>
      {delta !== null && (
        <text x="497" y="67" textAnchor="end" fontSize="14" fill={delta < 0 ? "var(--danger)" : "var(--muted)"}>
          {values[ix - 1][1]} → {v} ({delta > 0 ? "+" : ""}
          {Number(delta.toPrecision(10))})
        </text>
      )}
      <g stroke="var(--stroke)">
        {[0, 1, 2, 3, 4].map((i) => (
          <path key={i} d={"M20 " + (292 - i * 44) + "h475"} strokeDasharray={i ? "2 4" : ""} />
        ))}
      </g>
      {values.map(([tag, s], i) => {
        const x = 29 + i * gap + (gap - width - depth) / 2,
          y = 292,
          h = (+s / max) * 176;
        const chosen = i === active;
        const quote = head[0] + " " + tag + ", " + head[1] + " " + s;
        const use = () => {
          set(i);
          preview(null);
        };
        return (
          <g
            key={i}
            role="button"
            tabIndex={0}
            aria-label={"Select " + quote}
            aria-pressed={chosen}
            transform={"translate(" + x + " " + y + ")"}
            onMouseEnter={() => preview(i)}
            onFocus={() => preview(i)}
            onBlur={() => preview(null)}
            onClick={use}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                use();
              }
            }}
          >
            <title>{quote}</title>
            <rect fill="transparent" x={-2} width={gap} y={-200} height={232} />
            {h > 0 && (
              <>
                <path
                  d={"M0 " + -h + "l" + depth + " " + -depth * 0.55 + "h" + width + "l-" + depth + " " + depth * 0.55 + "Z"}
                  fill={chosen ? "var(--selected-text)" : "var(--muted)"}
                />
                <path
                  d={"M" + width + " 0v-" + h + "l" + depth + " " + -depth * 0.55 + "v" + h + "Z"}
                  fill={chosen ? "var(--glint)" : "var(--stroke)"}
                />
                <rect width={width} height={h} y={-h} fill={chosen ? accentColor : "url(#" + id + ")"} />
              </>
            )}
            {ix === i && <path d={"M0 5h" + width} stroke={chosen ? accentColor : graphite} strokeWidth="2" />}
            {values.length <= 12 && (
              <text
                x={width / 2}
                y="26"
                fontSize={values.length <= 9 ? 14 : 12}
                textAnchor="middle"
                fill={chosen ? "var(--action)" : "var(--muted)"}
              >
                {short(tag, 5)}
              </text>
            )}
            {values.length <= 9 && s.length < 7 && (
              <text
                x={width / 2}
                y={-h - depth * 0.55 - 9}
                fontSize={s.length < 5 ? 14 : 12}
                textAnchor="middle"
                fill={chosen ? "var(--action)" : "var(--muted)"}
              >
                {s}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function Evidence({ steps, at, pick, expand, matches, lit, row, setRow }: Props) {
  const step = steps[at];
  const run = projectRun(steps, steps.length - 1);
  const pages = run.resources
    .map((resource) => resource.visits[resource.visits.length - 1])
    .filter((i) => run.sequence[i] !== run.sequence[at])
    .sort((a, b) => b - a)
    .slice(0, 2)
    .reverse();
  pages.push(at);
  pages.sort((a, b) => a - b);
  const series = chartOf(step);
  if (series) return <Plot series={series} row={row} setRow={setRow} />;
  return (
    <div
      className="lb-documents"
      data-all={pages.length === steps.length}
      role="group"
      aria-label="Resources across this run"
    >
      {pages.map((i) => {
        const s = steps[i];
        const active = at === i;
        const match = matches.find((m) => m.index === i);
        return (
          <button
            key={i}
            className="lb-stratum"
            data-lit={lit === i}
            data-active={active}
            aria-pressed={active}
            aria-label={"Inspect " + stepWords(s).title}
            title={stepWords(s).title}
            onClick={() => (active ? expand() : pick(i))}
          >
            <FileSnapshot step={s} match={match?.text} />
            <span>
              <strong>{short(subject(s), 24)}</strong>
              <small>
                {String(i + 1).padStart(2, "0")} · {match ? "Line " + match.line : sheetInfo(s)}
              </small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Page({ step, match }: { step: ToolStep; match?: string }) {
  const data = chartOf(step);
  const max = data && Math.max(1, ...data.values.map((v) => +v[1]));
  const gap = data ? 216 / data.values.length : 0;
  return (
    <Sheet>
      {" "}
      <g className="lb-print">
        {data && max ? (
          <g>
            <text fill={graphite} x="18" y="39" fontSize="22" fontWeight="520">
              {short(data.head[1], 18)}
            </text>
            {data.values.map((v, i) => {
              const h = 98 * (+v[1] / max);
              return <rect key={i} x={20 + i * gap} y={157 - h} height={h} width={gap * 0.76} fill="var(--muted)" />;
            })}
          </g>
        ) : (
          <Projection step={step} match={match} />
        )}
      </g>
    </Sheet>
  );
}

const sample = parseGrid(exampleTable, "Sample itinerary")!;
export function ItinerarySnapshot() {
  const xs = sample.rows.map((row) => +row[sample.lon]);
  const ys = sample.rows.map((row) => +row[sample.lat]);
  const scale = 125 / (Math.max(...xs) - Math.min(...xs));
  const points = xs.map((x, i) => [66 + (x - Math.min(...xs)) * scale, 130 - (ys[i] - Math.min(...ys)) * scale]);
  return (
    <svg viewBox="0 0 402 236" aria-hidden="true">
      <Sheet>
        {Array.from({ length: 8 }, (_, i) => (
          <path key={i} d={`M${16 + 32 * i} 6v170`} stroke="var(--edge)" opacity=".32" />
        ))}
        {Array.from({ length: 6 }, (_, i) => (
          <path key={i} d={`M6 ${10 + 32 * i}h246`} stroke="var(--edge)" opacity=".32" />
        ))}
        <polyline
          points={points.map((pt) => pt.join(",")).join(" ")}
          stroke="var(--ink-deep)"
          strokeWidth="4"
          strokeDasharray="7 5"
          fill="none"
        />
        {points.map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={i === 0 ? 12 : 8}
            fill={i === 0 ? "#ea7846" : "var(--ink-deep)"}
            stroke="var(--leaf-top)"
            strokeWidth="3"
          />
        ))}
      </Sheet>
    </svg>
  );
}

function Sheet({ children }: { children: ReactNode }) {
  const id = useId();
  return (
    <g className="lb-material">
      <defs>
        <linearGradient id={id + "face"} x1="0" x2="1" y1=".1" y2=".86">
          <stop stopColor="var(--leaf-top)" />
          <stop offset=".65" stopColor="var(--leaf-base)" />
          <stop offset="1" stopColor="var(--leaf-tip)" />
        </linearGradient>
        <linearGradient id={id + "side"}>
          <stop stopColor="var(--leaf-rim)" />
          <stop offset=".57" stopColor="var(--leaf-side)" />
          <stop offset=".585" stopColor="var(--leaf-rim)" />
          <stop offset="1" stopColor="var(--leaf-side)" />
        </linearGradient>
      </defs>
      <g transform="translate(169 30) matrix(.86 .43 -.86 .43 0 0)">
        <rect x="4" width="250" height="177" rx="6" fill="var(--shadow)" style={{ filter: "blur(11px)" }} />
      </g>
      <g transform="translate(0 6)">
        <rect
          className="lb-face"
          width="258"
          height="182"
          transform="translate(169 14) matrix(.86 .43 -.86 .43 0 0)"
          fill={"url(#" + id + "side)"}
          stroke="var(--leaf-side)"
          strokeWidth="4"
        />
      </g>
      <g transform="translate(0 3)">
        <rect
          className="lb-face"
          width="258"
          height="182"
          transform="translate(169 14) matrix(.86 .43 -.86 .43 0 0)"
          fill="var(--leaf-side)"
          stroke="var(--leaf-rim)"
          strokeWidth="1.5"
        />
      </g>
      <g className="lb-face" transform="translate(169 14) matrix(.86 .43 -.86 .43 0 0)">
        <rect
          className="lb-page"
          width="258"
          height="182"
          fill={"url(#" + id + "face)"}
          stroke="var(--leaf-rim)"
          strokeWidth="1.3"
        />
        {children}
        <path d="M1 180.5H257" stroke="var(--leaf-rim)" strokeWidth="2" />
      </g>
    </g>
  );
}

// Earlier snapshots stay outside the current run's action sequence.
export function FileSnapshot({ step, match }: { step: ToolStep; match?: string }) {
  return (
    <svg viewBox="0 0 402 236" aria-hidden="true">
      {step.outcome === "failed" ? (
        <g transform="translate(169 14) matrix(.86 .43 -.86 .43 0 0)">
          <rect
            width="258"
            height="182"
            fill="var(--danger-wash)"
            stroke="var(--danger)"
            strokeWidth="3"
            strokeDasharray="7 6"
          />
          <path d="m108 74 40 40m-40 0-40 40" stroke="var(--danger)" strokeWidth="4" />
        </g>
      ) : (
        <Page step={step} match={match} />
      )}
    </svg>
  );
}
export function snapshotInfo(s: ToolStep) {
  const data = chartOf(s);
  if (data) return data.values.length + " rows · " + data.head[1];
  const text = body(s);
  const first = text.split("\n")[0];
  return first.startsWith("# ") ? first.slice(2) + " · " + sheetInfo(s) : sheetInfo(s);
}
