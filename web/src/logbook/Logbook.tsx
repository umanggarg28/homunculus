import { Itinerary, editableItinerary } from "./Itinerary";
import { earlierReply, repeatTitle, concernsWorkspace } from "@/activity/duplicates";
import { RunView } from "@/visuals/RunView";
import {
  parseGrid,
  gridFor,
  rowText,
  exampleTable,
  exampleRequest,
  withTable,
  splitTable,
  mentionedRecord,
} from "@/visuals/model";
import { GridView } from "@/visuals/GridView";
import { RunSummary } from "./RunSummary";
import { SourceTrace } from "./SourceTrace";
import { Compare } from "./Compare";
import { useState, useEffect, useRef, useMemo, Fragment } from "react";
import { Mark as Brand } from "@/shell/Mark";
import { TopBar } from "@/shell/Nav";
import { useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
  ArrowRight,
  Columns2,
  Terminal,
  Wrench,
  Users,
  Trash2,
  FileInput,
  CircleCheck,
  Activity,
  Check,
  ChevronRight,
  ChevronLeft,
  Clock3,
  Copy,
  File,
  FileText,
  FilePenLine,
  Globe2,
  FolderOpen,
  Search,
  Maximize2,
  X,
  SquarePen,
  History,
  CornerDownLeft,
  CircleAlert,
  Pause,
  Play,
  Paperclip,
  PanelRightOpen,
} from "lucide-react";
import { api, type Approval, type Job } from "@/lib/api";
import { type ToolStep } from "@/lib/toolSteps";
import { useWaker } from "@/hooks/useWaker";
import { useApprovals } from "@/hooks/useApprovals";
import type { useChatStream } from "@/hooks/useChatStream";
import { AskPanel } from "@/approvals/AskPanel";

import { Composer } from "@/thread/Composer";
import { MarkdownMessage } from "@/thread/Markdown";
import { WorkSurface } from "@/studio/WorkSurface";
import {
  Evidence,
  FileSnapshot,
  ItinerarySnapshot,
  snapshotInfo,
  stepWords,
  outcomeLabel,
  subject,
  matchReply,
  chartOf,
  firstRow,
  quoteProps,
  withLine,
} from "./Evidence";

interface Props {
  chat: ReturnType<typeof useChatStream>;
  draft: string;
  setDraft: (text: string) => void;
  add: (text: string) => void;
  pending?: Approval;
}
const shortName = (s: string) => (s.length > 42 ? "…" + s.slice(-41) : s);
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
const title = (j: Job) =>
  j.notice ? "Decision follow-up" : j.reason || j.message || (j.unprompted ? "Autonomous task" : "Untitled task");
const modes = ["Summary", "Steps", "Log"] as const;
const asTool = (s: Job["steps"][number]) => ({ ...s, durationMs: 0 });
const count = (n: number, what: string) => n + " " + what + (n === 1 ? "" : "s");
function CopyText({ text }: { text: string }) {
  const [copied, set] = useState("");
  return (
    <button
      title="Copy reply"
      aria-label="Copy reply"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          set("Copied");
        } catch {
          set("Copy unavailable");
        }
        setTimeout(() => set(""), 1800);
      }}
    >
      {copied ? (
        <>
          <Check /> {copied}
        </>
      ) : (
        <Copy />
      )}
    </button>
  );
}

function Today({ jobs, hour, selectHour }: { jobs: Job[]; hour: number | null; selectHour: (hour: number | null) => void }) {
  const day = new Date();
  const today = jobs.filter((j) => new Date(j.started).toDateString() === day.toDateString());
  const totalActions = today.reduce((n, j) => n + j.steps.length, 0);
  const activity = Array.from({ length: 24 }, (_, hour) => today.filter((j) => new Date(j.started).getHours() === hour));
  const height = Math.max(2, ...activity.map((a) => a.length));
  return (
    <section className="lb-day">
      <div className="lb-row">
        <h2>Today{today.length >= 100 ? " · Latest 100" : ""}</h2>
        <time>{day.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</time>
      </div>
      <div className="lb-stats">
        {[
          [today.length, today.length === 1 ? "Run" : "Runs"],
          [totalActions, totalActions === 1 ? "Action" : "Actions"],
          [today.filter((j) => j.unprompted).length, "On its own"],
        ].map(([n, label]) => (
          <span key={label}>
            <b>{n}</b>
            {label}
          </span>
        ))}
      </div>
      <div className="lb-hours" aria-label="Runs by hour">
        {activity.map((runs, i) => (
          <button
            key={i}
            disabled={!runs.length}
            aria-pressed={i === hour}
            onClick={() => selectHour(i === hour ? null : i)}
            aria-label={i + ":00, " + count(runs.length, "run")}
            title={i + ":00 · " + count(runs.length, "run")}
            style={{ height: 3 + (26 * runs.length) / height }}
          />
        ))}
      </div>
      <div className="lb-row lb-ruler">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
    </section>
  );
}

const actionIcons: Record<string, typeof File> = {
  read: FileText,
  write: FilePenLine,
  edit: FilePenLine,
  rename: FileInput,
  delete: Trash2,
  list: FolderOpen,
  search: Search,
  web_search: Search,
  web_fetch: Globe2,
  shell: Terminal,
  spawn_agent: Users,
  delegate: Users,
  agent_task: Users,
  handoff: Users,
};
function RunResult({
  steps,
  running,
  interrupted,
}: {
  steps: ToolStep[];

  running: boolean;
  interrupted: boolean;
}) {
  const failed = steps.filter((s) => s.outcome === "failed").length;
  const requested = steps.filter((s) => s.outcome === "waiting").length;
  const changed = steps.filter((s) => s.outcome === "ok" && ["edit", "write", "rename", "delete"].includes(s.name)).length;
  function result(kind: string, label: string, Icon?: typeof File) {
    return (
      <span className="run-result" data-result={kind}>
        {Icon && <Icon aria-hidden="true" />}
        {label}
      </span>
    );
  }

  if (running) return result("running", "Working", Activity);
  if (interrupted) return result("failed", "Stopped", CircleAlert);
  if (failed) return result("failed", failed + " failed", CircleAlert);
  if (requested) return result("idle", "Approval requested", Clock3);
  if (changed) return result("done", count(changed, "file change"), FilePenLine);
  return steps.length ? result("done", "Completed", CircleCheck) : result("idle", "Reply only");
}

function Events({
  steps,
  at,
  inspect,
  preview,
  mode,
}: {
  steps: ToolStep[];
  at: number;
  inspect: (i: number) => void;
  preview: (i: number | null) => void;
  mode: (typeof modes)[number];
}) {
  return (
    <div className="lb-events">
      {steps.map((s, i) => {
        const { title, why } = stepWords(s);
        const Icon = actionIcons[s.name] ?? Wrench;
        return (
          <div key={i}>
            <button
              onMouseEnter={() => preview(i)}
              onFocus={() => preview(i)}
              onBlur={() => preview(null)}
              onMouseLeave={() => preview(null)}
              data-action={i}
              onClick={() => inspect(i)}
              aria-current={i === at ? "step" : undefined}
              data-outcome={s.outcome}
            >
              <span className="lb-node">{s.outcome === "ok" ? String(i + 1).padStart(2, "0") : <CircleAlert />}</span>
              <Icon className="action-icon" aria-hidden="true" />
              <span>
                {title}
                {why && <small>{why}</small>}
              </span>
              {s.durationMs > 0 && <time>{s.durationMs < 100 ? "<0.1" : (s.durationMs / 1000).toFixed(1)}s</time>}
              <ChevronRight />
            </button>
            {mode === "Log" && (
              <pre>
                {s.name} {s.arguments}
                {"\n"}
                {s.result}
              </pre>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Logbook({ chat, draft, setDraft, add, pending }: Props) {
  const waker = useWaker();
  const { approvals } = useApprovals();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [offline, setOffline] = useState(false);
  const [loaded, ready] = useState(false);
  const [params, setParams] = useSearchParams();
  const selected = params.get("run");
  const select = (j: Job | null) => {
    if ((j?.job ?? null) === selected) return;
    const next = new URLSearchParams(params);
    if (j) next.set("run", j.job);
    else next.delete("run");
    setParams(next, { replace: true });
  };
  const [cursor, seek] = useState<number | null>(null);
  const [display, setMode] = useState<(typeof modes)[number] | null>(null);
  const [reading, read] = useState(false);
  const [details, setDetails] = useState<boolean | null>(null);
  const [row, setRow] = useState<{ step: number; index: number } | null>(null);
  const [trace, setTrace] = useState<{ index: number; action: boolean } | null>(null);
  const lit = trace?.index ?? null;
  const illuminate = (index: number | null, action = false) => setTrace(index === null ? null : { index, action });
  const sidebar = useRef<HTMLDialogElement>(null);
  const [hour, selectHour] = useState<number | null>(null);
  const [query, filter] = useState("");
  const [menu, menuOpen] = useState(false);
  const [expanded, expand] = useState(false);
  const [pair, compare] = useState<number | null>(null);
  const [attached, attach] = useState<{ text: string; description: string } | null>(null);
  const [fresh, begin] = useState(() => params.get("sample") === "itinerary");
  useEffect(() => {
    if (params.get("sample") === "itinerary") {
      if (!draft && !chat.sending && !pending) setDraft(exampleRequest);
      const next = new URLSearchParams(params);
      next.delete("sample");
      next.delete("run");
      setParams(next, { replace: true });
    }
  }, [params]);
  const [issue, setIssue] = useState("");
  const library = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLDivElement>(null);
  const inspector = useRef<HTMLDialogElement>(null);
  const { sending, messages, toolCalls } = chat;
  const decisions = approvals.map((a) => a.id + a.status + a.follow_up).join();
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const rows = await api.activity();
        if (alive) {
          setJobs(rows);
          setOffline(false);
          ready(true);
        }
      } catch {
        if (alive) setOffline(true);
      }
    };
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [sending, decisions, waker.status?.working]);
  const current = messages[messages.length - 1];
  const following = sending || !!current?.ts;
  // Preserve the streaming turn until the server has archived that exact request.
  const lastRequest = [...messages].reverse().find((m) => m.role === "user");
  const recent = jobs[0];
  const archived = recent?.ended && recent.message === lastRequest?.content && recent.reply === current?.content;
  const browsing = !sending && !pending && selected && jobs.find((j) => j.job === selected);
  const background =
    recent &&
    (recent.unprompted || recent.notice) &&
    (!lastRequest?.ts || Date.parse(recent.started) > Date.parse(lastRequest.ts));
  const missing = !!selected && loaded && !browsing && !sending && !pending;
  const job = fresh || sending || missing ? null : browsing || (!following || archived || background ? recent : null);
  const steps: ToolStep[] = useMemo(
    () => (fresh || missing ? [] : job ? job.steps.map(asTool) : toolCalls),
    [job, fresh, missing, toolCalls],
  );
  const last = steps.length - 1;
  const answer =
    fresh || missing
      ? ""
      : job
        ? job.reply || job.error
        : current?.role === "assistant"
          ? current.content || current.error
          : "";
  const matches = useMemo(() => matchReply(steps, answer || ""), [steps, answer]);
  const pinned = Math.min(last, cursor ?? (!sending ? matches[0]?.index : undefined) ?? last);
  const previewing = !pending && !expanded && !sending && pair === null && lit !== null && lit <= last;
  const at = previewing ? lit : pinned;
  const step = steps[at];
  const dataset = useMemo(() => step && gridFor(step), [step]);
  const chart = useMemo(() => step && chartOf(step), [step]);
  const match = matches.find((m) => m.index === at);
  const rowIndex = Math.min(
    (dataset?.rows.length || chart?.values.length || 1) - 1,
    (previewing && !trace?.action ? match?.row : null) ??
      (row?.step === at ? row.index : (match?.row ?? firstRow(chart, answer || ""))),
  );
  const selectedRow = chart?.values[rowIndex];
  const bind = (i: number) => ({
    onMouseEnter: () => illuminate(i),
    onMouseLeave: () => illuminate(null),
    onFocus: () => illuminate(i),
    onBlur: () => illuminate(null),
  });
  const timeFiltered =
    hour === null
      ? jobs
      : jobs.filter(
          (j) => new Date(j.started).toDateString() === new Date().toDateString() && new Date(j.started).getHours() === hour,
        );
  const mode = display || (!sending && steps.length > 3 ? "Summary" : "Steps");
  const alt = steps.findIndex((s, i) => i !== at && s.outcome === "ok" && subject(s) !== subject(step));
  const other = alt !== -1 ? alt : at > 0 ? at - 1 : 1;
  const highlight = match?.row == null ? match?.text : undefined;
  const ask = fresh || missing ? "" : job ? title(job) : lastRequest?.content;
  useEffect(() => {
    const pane = file.current?.querySelector(".sheet-body");
    const mark = highlight ? pane?.querySelector("mark") : pane?.querySelector("tr[data-selected=true]");
    if (pane && mark) {
      const top = mark.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (top < 36 || top + mark.clientHeight > pane.clientHeight - 8)
        pane.scrollTop += top - (pane.clientHeight - mark.clientHeight) / 2;
    }
  }, [highlight, expanded, at, rowIndex]);
  const running = sending || !!(job && !job.ended && !browsing) || !!waker.status?.working;
  const status = offline
    ? "Disconnected"
    : pending
      ? "Needs approval"
      : running
        ? "Working"
        : waker.status?.paused
          ? "Paused"
          : "Ready";
  const files = useMemo(() => {
    const seen = new Set<string>();
    return jobs
      .flatMap((j) => j.steps.map((s, i) => ({ s, i, j })).reverse())
      .filter(({ s }) => {
        if (!["read", "write", "edit", "rename"].includes(s.name) || s.outcome !== "ok") return false;
        const name = subject(asTool(s));
        if (seen.has(name)) return false;
        seen.add(name);
        return true;
      });
  }, [jobs]);
  const snapshots = useMemo(() => {
    const excerpts = new Map<string, ReturnType<typeof matchReply>>();
    return files.slice(0, 6).map(({ j, i, s }) => {
      if (!excerpts.has(j.job)) excerpts.set(j.job, matchReply(j.steps.map(asTool), j.reply || ""));
      const saved = asTool(s);
      return { j, i, saved, name: subject(saved), excerpt: excerpts.get(j.job)?.find((m) => m.index === i)?.text };
    });
  }, [files]);
  const repeated = !running && !pending ? earlierReply(job, jobs) : undefined;
  const checkFiles = () =>
    add(
      "List the files in the workspace first. Read only the files relevant to this request. Cite the files you checked.\n" +
        ask,
    );
  const retry = () => add("Reconsider this request on its own. If you need more information, ask me.\n" + ask);
  const { question, table } = useMemo(() => splitTable(draft), [draft]);
  const submitted = useMemo(() => splitTable(ask || ""), [ask]);
  const grid = useMemo(
    () =>
      step || pending
        ? undefined
        : running
          ? parseGrid(submitted.table, "Request")
          : parseGrid(table, "Draft") || parseGrid(answer || "", "Reply") || parseGrid(submitted.table, "Request"),
    [step, running, pending, table, answer, submitted.table],
  );
  const fromRequest = grid?.origin === "Request";
  const mention = useMemo(
    () => (fromRequest && !repeated && !running ? mentionedRecord(grid, answer || "") : undefined),
    [grid, fromRequest, answer, repeated, running],
  );
  const [requestView, setRequestView] = useState<string>();
  const requestRow = row?.step === -1 ? row.index : (mention?.row ?? 0);
  const [rawTrip, setRawTrip] = useState(false);
  const [stop, pickStop] = useState(0);
  const sampleDraft = table.startsWith(exampleTable.split("\n")[0]);
  const itinerary = useMemo(
    () => (sampleDraft && grid && !question.includes("\n") && editableItinerary(grid, table) ? grid : null),
    [grid, table, sampleDraft, question],
  );
  const editing = itinerary && !rawTrip && !ask && !answer && !running && !missing;
  const stopIndex = itinerary ? Math.min(stop, itinerary.rows.length - 1) : 0;
  const clearSample = () => {
    setDraft("");
    setRawTrip(false);
    pickStop(0);
    focusDraft();
  };
  const welcome = loaded && !jobs.length && !ask && !answer && !running && !pending && !waker.status && !offline;
  const solo = !pending && !step && !grid;
  const reset = () => {
    compare(null);
    read(false);
    setMode(null);
    setRequestView(undefined);
    setDetails(null);
    setRow(null);
    illuminate(null);
    seek(null);
    expand(false);
    menuOpen(false);
    log.current?.scrollTo(0, 0);
  };
  const choose = (j: Job, i?: number) => {
    if (sending || pending) return;
    reset();
    begin(false);
    select(j);
    sidebar.current?.close();
    if (i != null) {
      seek(i);
      expand(true);
    }
    library.current?.close();
  };
  const focusDraft = () => requestAnimationFrame(() => document.getElementById("msg")?.focus());
  const start = () => {
    select(null);
    reset();
    begin(true);
    focusDraft();
  };
  const send = (text: string) => {
    attach(null);
    reset();
    select(null);
    begin(false);
    chat.send(text);
  };
  const show = (i: number) => {
    illuminate(null);
    seek(i === last && sending ? null : i);
    menuOpen(false);
  };
  const cite = (i: number) => {
    show(i);
    const row = matches.find((m) => m.index === i)?.row;
    if (row != null) setRow({ step: i, index: row });
    if (pending || matchMedia("(max-width:880px)").matches) expand(true);
  };
  const renderRequestMatch = (text: string) => {
    if (!mention) return text;
    const start = text.indexOf(mention.text);
    if (start < 0) return text;
    return (
      <>
        {text.slice(0, start)}
        <button
          className="lb-cited"
          data-current={requestRow === mention.row}
          data-origin="request"
          onClick={() => setRow({ step: -1, index: mention.row })}
          aria-label={"View matching " + mention.text + " in your request"}
        >
          <span>{mention.text}</span>
        </button>
        {text.slice(start + mention.text.length)}
      </>
    );
  };
  const renderText = (text: string) => {
    const citations = matches
      .filter((m) => text.includes(m.text))
      .sort((a, b) => text.indexOf(a.text) - text.indexOf(b.text));
    if (!citations.length) return text;
    let start = 0;
    const parts = citations.map((m) => {
      const offset = text.indexOf(m.text, start);
      if (offset < 0) return null;
      const before = text.slice(start, offset);
      start = offset + m.text.length;
      const punctuation = text.slice(start).match(/^[.,!?;:]+/)?.[0] || "";
      start += punctuation.length;
      return (
        <Fragment key={m.index}>
          {before}
          <span
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                cite(m.index);
              }
            }}
            className="lb-cited"
            data-new-sentence={/[.!?]\s+$/.test(before)}
            data-short={m.text.length <= 16}
            data-origin={m.index}
            data-current={m.index === at}
            title={subject(steps[m.index]) + (m.row != null ? " · " + m.text : " · Line " + m.line)}
            aria-label={"View matching " + (m.row != null ? m.text : "line " + m.line) + " in " + subject(steps[m.index])}
            {...bind(m.index)}
            onClick={() => cite(m.index)}
          >
            <span>
              {m.text}
              {punctuation}
            </span>
          </span>
        </Fragment>
      );
    });
    return (
      <>
        {parts}
        {text.slice(start)}
      </>
    );
  };
  const inspect = (i: number) => {
    show(i);
    if (pending || i === pinned || matchMedia("(max-width: 880px)").matches) expand(true);
  };
  useEffect(() => {
    if (sending || pending) {
      select(null);
      begin(false);
      reset();
      library.current?.close();
      sidebar.current?.close();
    }
  }, [sending, pending?.id]);
  // Archiving a streamed turn may give it a job ID while the operator is still reading.
  const currentId = useRef<string>();
  useEffect(() => {
    if (!browsing && !sending && job) {
      if (currentId.current && currentId.current !== job.job && !archived) reset();
      currentId.current = job.job;
    }
  }, [job?.job, browsing, sending, archived]);
  useEffect(() => {
    if (sending && cursor === null && log.current && !answer) log.current.scrollTop = log.current.scrollHeight;
  }, [sending, last, current?.content?.length, cursor]);
  useEffect(() => {
    if (pending) log.current?.scrollTo(0, 0);
  }, [pending?.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        illuminate(null);
        expand(false);
        menuOpen(false);
      }
      if (pair !== null || inspector.current?.open || sidebar.current?.open) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !pending) {
        e.preventDefault();
        filter("");
        library.current?.showModal();
      }
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        library.current?.open ||
        pending
      )
        return;
      if (e.key === "ArrowLeft" && pinned > 0) show(pinned - 1);
      if (e.key === "ArrowRight" && pinned < last) show(pinned + 1);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  useEffect(() => {
    if (!sending && cursor === null) log.current?.scrollTo(0, 0);
  }, [sending]);
  const duration = job?.ended ? Math.max(0, (Date.parse(job.ended) - Date.parse(job.started)) / 1000) : null;
  const routine = async (action: () => Promise<void>) => {
    try {
      await action();
      setIssue("");
    } catch {
      setIssue("Could not update the schedule.");
    }
  };
  const matchingFiles = files.filter(({ s }) => subject(asTool(s)).toLowerCase().includes(query.toLowerCase()));
  const choices = jobs.filter(
    (j) => title(j).toLowerCase().includes(query.toLowerCase()) || j.reply?.toLowerCase().includes(query.toLowerCase()),
  );
  useEffect(() => {
    const node = inspector.current;
    if (!node) return;
    if (expanded && step && !node.open) node.showModal();
    if (!expanded && node.open) node.close();
  }, [expanded, step, pending]);
  const refLine = matches.find((m) => m.index === at)?.line;
  const quote = (text: string) => {
    expand(false);
    const name = subject(step);
    const linked = refLine && highlight && text.endsWith(JSON.stringify(highlight));
    const reference = withLine(text, step, match);
    attach({
      text: reference,
      description:
        shortName(name) +
        (linked ? " · Line " + refLine : selectedRow && chart ? " · " + chart.head[0] + " " + selectedRow[0] : ""),
    });
    add(reference);
  };
  const detailsOpen = details ?? (!pending && (running || steps.length > 3 || steps.some((s) => s.outcome !== "ok")));
  const previous = !!browsing && job?.job !== recent?.job;
  const linked =
    !pending && !sending && !expanded && pair === null && !!match && (match.row == null || match.row === rowIndex);
  const surface = step ? (
    <WorkSurface
      key={at + ":" + subject(step) + job?.job}
      title={subject(step)}
      step={step}
      {...(dataset
        ? { quoteLabel: "Quote row", quoteText: rowText(dataset, rowIndex) }
        : quoteProps(chart, rowIndex, match))}
      tabular={!expanded}
      row={rowIndex}
      setRow={(index) => setRow({ step: at, index })}
      outcome={outcomeLabel(step) + (match && match.row == null ? " · L" + match.line : "")}
      add={quote}
    />
  ) : null;
  return (
    <div
      className="lb"
      data-welcome={welcome}
      data-solo={solo}
      data-expand={expanded && !!step}
      data-lit={lit !== null && lit === at}
      data-linked={linked && !trace?.action}
    >
      {(linked || (previewing && trace?.action)) && (
        <SourceTrace key={at} index={at} action={!!trace?.action} row={match?.row} />
      )}
      {mention && requestRow === mention.row && requestView === "Table" && (
        <SourceTrace index="request" action={false} row={mention.row} />
      )}
      {pair !== null && step && !pending && (
        <Compare
          initialRow={rowIndex}
          steps={steps}
          at={at}
          other={pair}
          matches={matches}
          add={(text, n) => {
            attach({ text, description: count(n, "reference") + " from comparison" });
            add(text);
          }}
          close={() => compare(null)}
        />
      )}
      <TopBar
        current="now"
        pill={status}
        onLibrary={() => {
          filter("");
          library.current?.showModal();
        }}
        onHome={() => {
          select(null);
          begin(false);
          reset();
        }}
      />
      <div className="lb-body">
        <dialog
          ref={sidebar}
          className="lb-drawer"
          aria-label="Recent runs"
          onClick={(e) => {
            if (e.target === e.currentTarget) sidebar.current?.close();
          }}
        >
          <aside className="lb-rail" aria-label="Logbook">
            <button className="lb-close-nav" aria-label="Close sidebar" onClick={() => sidebar.current?.close()}>
              <X />
            </button>
            <Today jobs={jobs} hour={hour} selectHour={selectHour} />
            <div className="lb-row lb-recent">
              {hour === null ? (
                <h2>Recent runs</h2>
              ) : (
                <button className="lb-hour" onClick={() => selectHour(null)}>
                  Today · {hour}:00 <X />
                </button>
              )}
              <button
                title="Search runs and files"
                aria-label="Search runs and files"
                onClick={() => {
                  filter("");
                  library.current?.showModal();
                }}
              >
                <Search />
              </button>
            </div>
            <div className="lb-jobs">
              {timeFiltered.map((j, i) => (
                <Fragment key={j.job}>
                  {new Date(j.started).toDateString() !== new Date().toDateString() &&
                    (!i || new Date(j.started).toDateString() !== new Date(timeFiltered[i - 1].started).toDateString()) && (
                      <time className="run-date">
                        {new Date(j.started).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                      </time>
                    )}
                  <button
                    key={j.job}
                    onClick={() => choose(j)}
                    disabled={sending || !!pending}
                    aria-current={job?.job === j.job ? "true" : undefined}
                  >
                    <span>
                      <i
                        data-status={
                          j.error || j.limit || j.steps.some((s) => s.outcome === "failed")
                            ? "failed"
                            : j.ended
                              ? "done"
                              : "busy"
                        }
                      />
                      {j.unprompted ? "Autonomous · " : ""}
                      {clock(j.started)} <span>{count(j.steps.length, "action")}</span>
                    </span>
                    <b>{title(j)}</b>
                  </button>
                </Fragment>
              ))}
              {!jobs.length && <p>{offline ? "Could not load recent runs." : "Your runs will appear here."}</p>}
            </div>
            {waker.status && (
              <section className="lb-schedule">
                <div className="lb-row">
                  <h2>Schedule</h2>
                  <button
                    aria-label={waker.status.paused ? "Resume" : "Pause"}
                    onClick={() => routine(waker.status?.paused ? waker.resume : waker.pause)}
                  >
                    {waker.status.paused ? <Play /> : <Pause />}
                  </button>
                </div>
                {waker.status.pending.slice(0, 2).map((p) => (
                  <p key={p.id}>
                    {p.why} · {clock(p.at)}
                  </p>
                ))}
                <p>{waker.status.paused ? "Paused" : "Next wake-up · " + clock(waker.status.next_timer)}</p>
                <button disabled={waker.status.working || waker.status.paused} onClick={() => routine(waker.wakeNow)}>
                  Wake now <ArrowRight />
                </button>
                {issue && <p role="alert">{issue}</p>}
              </section>
            )}
          </aside>
        </dialog>
        <main className="lb-main" data-live={running && !previous && !pending}>
          <div className="lb-top">
            <button
              title="Recent runs and schedule"
              aria-label="Recent runs"
              aria-haspopup="dialog"
              onClick={() => sidebar.current?.showModal()}
            >
              <PanelRightOpen /> Runs
            </button>
            {!welcome && !pending && !editing && (
              <span>
                {previous
                  ? "Earlier run"
                  : job?.unprompted
                    ? "Autonomous run"
                    : running
                      ? "In progress"
                      : fresh || !ask
                        ? "New request"
                        : job?.error || job?.limit
                          ? "Interrupted"
                          : "Latest run"}
              </span>
            )}
            {previous ? (
              <button
                onClick={() => {
                  select(null);
                  reset();
                }}
              >
                Latest <ArrowRight />
              </button>
            ) : pending || (!ask && !sending) ? null : (
              <button title="New request in this conversation" disabled={sending} onClick={start}>
                <SquarePen />
                New request
              </button>
            )}
          </div>
          <div className="lb-scroll" ref={log}>
            {editing ? (
              <Itinerary
                grid={itinerary}
                selected={stopIndex}
                select={pickStop}
                question={question}
                setQuestion={(q) => setDraft(withTable(q, table))}
                edit={(csv) => setDraft(withTable(question, csv))}
                source={() => {
                  setRawTrip(true);
                  focusDraft();
                }}
                clear={clearSample}
                send={() => {
                  send(draft);
                  clearSample();
                }}
              />
            ) : !ask && !pending && !step && !answer && !running ? (
              <div className="lb-empty">
                <Brand />
                <h1>
                  {missing
                    ? "This run is no longer in recent history."
                    : sampleDraft
                      ? "Itinerary source"
                      : "What should we work on?"}
                </h1>
                {sampleDraft ? (
                  <p className="sample-caption">Edit the CSV below. The map uses the latitude and longitude in each row.</p>
                ) : (
                  [
                    "List the files in my workspace.",
                    "Review my open tasks and suggest what to do next.",
                    "Summarize recent changes in my memory.",
                  ].map((t) => (
                    <button key={t} onClick={() => add(t)}>
                      {t}
                      <ArrowUpRight />
                    </button>
                  ))
                )}
                {!draft && (
                  <button
                    className="lb-sample"
                    onClick={() => {
                      setRawTrip(false);
                      pickStop(0);
                      setDraft(exampleRequest);
                    }}
                  >
                    <ItinerarySnapshot />
                    <span>
                      Explore the sample itinerary<small>5 stops · Interactive map and costs</small>
                    </span>
                    <ArrowUpRight />
                  </button>
                )}
                {itinerary && (
                  <button onClick={() => setRawTrip(false)}>
                    Edit as table <ArrowRight />
                  </button>
                )}
                {sampleDraft && (
                  <button onClick={clearSample}>
                    Clear sample <X />
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="lb-when">
                  {job?.started && (
                    <time>
                      {new Date(job.started).toLocaleDateString("en-US", { month: "short", day: "numeric" })} ·{" "}
                      {clock(job.started)}
                    </time>
                  )}
                  {duration != null && (
                    <span>
                      <Clock3 />
                      {duration < 0.1 ? "<0.1" : duration.toFixed(1)}s
                    </span>
                  )}
                  {job?.cost != null && <span>${job.cost.toFixed(3)}</span>}
                  {mention && <span>No tools used</span>}
                  {!pending && (steps.length > 0 || sending || job?.error || job?.limit) && (
                    <RunResult
                      steps={steps}
                      running={sending || !!(job && !job.ended)}
                      interrupted={job ? !!(job.error || job.limit) : !!current?.error}
                    />
                  )}
                </div>
                {ask && (
                  <div className="lb-question" data-open={reading}>
                    <h1>{!reading && fromRequest && submitted.question ? submitted.question : ask}</h1>
                    {(ask.length > 124 || (fromRequest && submitted.question)) && (
                      <button onClick={() => read(!reading)} aria-expanded={reading}>
                        {reading ? "Show less" : "Full request"}
                      </button>
                    )}
                  </div>
                )}
                {answer && (
                  <article className="lb-answer" data-long={answer.length > 350}>
                    <div className="lb-row">
                      <b>
                        <Brand />
                        Homunculus
                      </b>
                      <div>
                        {previous && (
                          <button
                            title="Add the earlier request and reply to your draft"
                            onClick={() =>
                              add("Earlier request " + JSON.stringify(ask) + "\nReply " + JSON.stringify(answer) + "\n")
                            }
                          >
                            Use this result
                          </button>
                        )}
                        <CopyText text={answer} />
                      </div>
                    </div>
                    {repeated ? (
                      <div className="lb-repeat" role="status">
                        <h2>{repeatTitle(ask)}</h2>
                        <p>No tools were used for this request.</p>
                        <div className="lb-recovery">
                          <button onClick={concernsWorkspace(ask) ? checkFiles : retry}>
                            {concernsWorkspace(ask) ? "Draft workspace check" : "Draft follow-up"} <ArrowRight />
                          </button>
                          <button title={title(repeated)} onClick={() => choose(repeated)}>
                            View matching reply ·{" "}
                            {new Date(repeated.started).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ·{" "}
                            {clock(repeated.started)} <ArrowUpRight />
                          </button>
                        </div>
                        <blockquote>
                          <MarkdownMessage text={answer} />
                        </blockquote>
                      </div>
                    ) : (
                      <MarkdownMessage
                        text={answer}
                        renderText={matches.length ? renderText : mention ? renderRequestMatch : undefined}
                      />
                    )}
                    {!steps.length && !running && !pending && !repeated && (
                      <div className="lb-unused">
                        {mention && requestView === "Table" && requestRow === mention.row ? (
                          <span>Matches row {mention.row + 1} in your table</span>
                        ) : mention ? (
                          <button
                            onClick={() => {
                              setRow({ step: -1, index: mention.row });
                              setRequestView("Table");
                              requestAnimationFrame(() =>
                                document
                                  .querySelector(".lb-work .viz-data tr[data-picked=true]")
                                  ?.scrollIntoView({ block: "nearest" }),
                              );
                            }}
                          >
                            View row {mention.row + 1} in your table <ArrowUpRight />
                          </button>
                        ) : (
                          "No tools used in this run"
                        )}
                        {!mention && concernsWorkspace(ask) && (
                          <button onClick={checkFiles}>
                            Draft workspace check <ArrowUpRight />
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                )}
                {steps.length > 0 && (
                  <section className="lb-process">
                    <div className="lb-row">
                      <button className="lb-toggle" aria-expanded={detailsOpen} onClick={() => setDetails(!detailsOpen)}>
                        <ChevronRight />
                        {count(steps.length, "action")}
                      </button>
                      {detailsOpen && (
                        <div className="lb-modes">
                          {modes.map((m) => (
                            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
                              {m}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {detailsOpen && mode !== "Summary" && (
                      <Events preview={(i) => illuminate(i, true)} steps={steps} at={at} inspect={inspect} mode={mode} />
                    )}
                    {detailsOpen && mode === "Summary" && step && (
                      <RunSummary
                        preview={(i) => illuminate(i, true)}
                        steps={steps}
                        at={at}
                        inspect={inspect}
                        job={job}
                        approvals={approvals}
                      />
                    )}
                  </section>
                )}
                {running && !pending && !previous && (
                  <p className="lb-working" role="status">
                    {current?.retrying ||
                      (answer
                        ? "Writing a reply…"
                        : steps.length
                          ? "Last action · " + stepWords(steps[last]).title
                          : "Working on your request…")}
                  </p>
                )}
                {job?.limit && <p role="status">Run stopped · {job.limit}</p>}
                {!job && current?.limitNote && <p>{current.limitNote}</p>}
              </>
            )}
            {solo && !running && files.length > 0 && (
              <section className="lb-earlier">
                <h2>Files from earlier runs</h2>
                <div className="lb-shelf">
                  {snapshots.map(({ j, i, saved, name, excerpt }) => {
                    return (
                      <div key={j.job + i}>
                        <button
                          className="lb-snapshot"
                          aria-label={"Open earlier result for " + name}
                          onClick={() => {
                            choose(j);
                            show(i);
                            if (matchMedia("(max-width:880px)").matches) expand(true);
                          }}
                        >
                          <FileSnapshot step={saved} match={excerpt} />
                          <span>
                            <time>
                              {new Date(j.started).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ·{" "}
                              {clock(j.started)}
                            </time>
                            <b>{name}</b>
                            <small>{snapshotInfo(saved)}</small>
                          </span>
                        </button>
                        <button
                          className="lb-add-file"
                          title={"Add " + name + " to draft"}
                          aria-label={"Add " + name + " to draft"}
                          onClick={() => add(JSON.stringify(name))}
                        >
                          <Paperclip />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
          {!editing && (
            <div className="lb-entry">
              {attached && draft.includes(attached.text) && (
                <div className="lb-context">
                  <FileText />
                  {attached.description}
                  <button
                    aria-label="Remove reference"
                    onClick={() => {
                      const i = draft.lastIndexOf(attached.text);
                      setDraft((draft.slice(0, i) + draft.slice(i + attached.text.length)).trim());
                      attach(null);
                      focusDraft();
                    }}
                  >
                    <X />
                  </button>
                </div>
              )}
              {menu && (
                <div className="lb-attach">
                  {files.map(({ s }) => (
                    <button
                      key={s.arguments}
                      onClick={() => {
                        add(JSON.stringify(subject(asTool(s))));
                        menuOpen(false);
                      }}
                    >
                      <FileText />
                      {subject(asTool(s))}
                    </button>
                  ))}
                </div>
              )}
              <Composer sending={sending} text={draft} setText={setDraft} onSend={send} onStop={chat.cancel} />
              {files.length > 0 && (
                <button
                  className="lb-clip"
                  onClick={() => menuOpen(!menu)}
                  aria-label="Reference a recent file"
                  aria-expanded={menu}
                >
                  <Paperclip />
                </button>
              )}
              {previous && <small>Messages go to the current conversation.</small>}
            </div>
          )}
        </main>
        {!solo && (
          <section className="lb-work" data-preview={previewing && trace?.action} aria-label="Agent workspace">
            {pending && (
              <section className="lb-approval" id="ask-panel">
                <AskPanel />
              </section>
            )}
            {!pending && (
              <>
                <div className="lb-row lb-workhead">
                  <h2>
                    {grid
                      ? grid.origin === "Draft"
                        ? sampleDraft
                          ? "Sample itinerary"
                          : "Draft preview"
                        : fromRequest
                          ? "From your request"
                          : "From the reply"
                      : dataset
                        ? "Recorded data"
                        : step?.name.startsWith("web_")
                          ? "Web research"
                          : chart
                            ? chart.head[1]
                            : step?.outcome === "waiting"
                              ? "Approval requested"
                              : step?.outcome === "failed"
                                ? "Action failed"
                                : step?.name === "write" || step?.name === "edit"
                                  ? "File changes"
                                  : step?.name === "read"
                                    ? "Source files"
                                    : step?.name === "shell"
                                      ? "Terminal"
                                      : "Workspace"}
                  </h2>
                  {last > 0 && (
                    <div>
                      <button
                        className="lb-compare-open"
                        title="Compare recorded actions"
                        onClick={() => {
                          show(at);
                          compare(other);
                        }}
                      >
                        <Columns2 />
                        Compare
                      </button>
                      <button aria-label="Previous action" disabled={at === 0} onClick={() => show(at - 1)}>
                        <ChevronLeft />
                      </button>
                      <span title="Selected action">
                        {at + 1} / {steps.length}
                      </span>
                      <button aria-label="Next action" disabled={at === last} onClick={() => show(at + 1)}>
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                </div>
                {step && (
                  <RunView
                    key={job?.job ?? lastRequest?.id}
                    steps={steps}
                    at={at}
                    select={show}
                    row={rowIndex}
                    setRow={(index) => setRow({ step: at, index })}
                    add={add}
                    reply={!sending ? answer || undefined : undefined}
                  >
                    <Evidence
                      steps={steps}
                      at={at}
                      pick={show}
                      matches={matches}
                      lit={lit}
                      row={rowIndex}
                      setRow={(index) => setRow({ step: at, index })}
                      expand={() => expand(true)}
                    />
                  </RunView>
                )}
                {sending && cursor !== null && cursor !== last && (
                  <button className="lb-return" onClick={() => seek(null)}>
                    Latest action <ArrowRight />
                  </button>
                )}
              </>
            )}
            {pending && !expanded ? null : step ? (
              <div className="lb-file" ref={file}>
                {expanded ? (
                  <dialog
                    ref={inspector}
                    className="lb-sheet-dialog"
                    aria-label={"Inspect " + subject(step)}
                    onCancel={() => expand(false)}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) expand(false);
                    }}
                  >
                    <button className="lb-expand" onClick={() => expand(false)} aria-label="Close inspector">
                      <X />
                    </button>
                    {surface}
                  </dialog>
                ) : (
                  <>
                    <button
                      className="lb-expand"
                      onClick={() => expand(true)}
                      aria-label="Expand result"
                      title="Expand result"
                    >
                      <Maximize2 />
                    </button>
                    {surface}
                  </>
                )}
              </div>
            ) : grid ? (
              <GridView
                key={grid.origin + job?.job + JSON.stringify(grid.head) + grid.metrics.join() + grid.lat}
                data={grid}
                viewName={fromRequest ? requestView : undefined}
                onView={fromRequest ? setRequestView : undefined}
                current={itinerary ? stopIndex : fromRequest ? requestRow : undefined}
                change={itinerary ? pickStop : fromRequest ? (index) => setRow({ step: -1, index }) : undefined}
                add={grid.origin === "Draft" ? undefined : add}
              />
            ) : null}
          </section>
        )}
      </div>
      <dialog
        ref={library}
        className="lb-library"
        aria-label="Library"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
          const list = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-match]:enabled"));
          const search = e.currentTarget.querySelector("input")!;
          if (e.key === "Enter" && e.target === search) {
            e.preventDefault();
            list[0]?.click();
            return;
          }
          if (!list.length || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
          e.preventDefault();
          const i = list.indexOf(e.target as HTMLButtonElement);
          if (e.key === "ArrowDown") (list[i + 1] ?? search).focus();
          else (i < 0 ? list[list.length - 1] : (list[i - 1] ?? search)).focus();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && !e.currentTarget.matches(":hover")) library.current?.close();
        }}
      >
        <div className="lb-row">
          <Search />
          <input
            autoFocus
            placeholder="Search runs and files"
            aria-label="Search runs and files"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          <button onClick={() => library.current?.close()} aria-label="Close library">
            <X />
          </button>
        </div>
        {matchingFiles.length > 0 && (
          <h3>
            <FolderOpen />
            Recent files
          </h3>
        )}
        {matchingFiles.map(({ j, i, s }) => (
          <button data-match key={j.job + i} disabled={sending || !!pending} onClick={() => choose(j, i)}>
            <File />
            <span>{subject(asTool(s))}</span>
            <ArrowUpRight />
          </button>
        ))}
        {choices.length > 0 && (
          <h3>
            <History />
            Runs
          </h3>
        )}
        {choices.map((j) => (
          <button data-match key={j.job} disabled={sending || !!pending} onClick={() => choose(j)}>
            <History />
            <span>{title(j)}</span>
            <CornerDownLeft />
          </button>
        ))}
        {!choices.length && !matchingFiles.length && (
          <p role="status">{query ? "No matching runs or files." : "No recorded work yet."}</p>
        )}
      </dialog>
    </div>
  );
}
