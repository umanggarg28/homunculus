import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApprovals } from "@/hooks/useApprovals";
import { useChatStream } from "@/hooks/useChatStream";
import { useJobsToday } from "@/hooks/useJobsToday";
import { api, type Approval, type Job } from "@/lib/api";
import { voiceOf } from "@/shell/voice";
import { useAgentState, type AgentKind } from "@/state/agentState";
import { AgentPane } from "./AgentPane";
import { DotGlobe } from "./DotGlobe";
import { createGaze, type Gaze } from "./gaze";
import { Library } from "./Library";
import { ThemeIcon } from "./icons";
import { chipsFor, decided, doneLine, meterFor, pathOf, stepsOf, turnsFor } from "./model";
import { Start } from "./Start";
import { useTheme } from "./theme";
import { WorkArea, type ShownTurn } from "./WorkArea";
import "./now.css";

// The state names the design's CSS colours by. A turn that went wrong or was stopped
// rests like an idle one; the status line and the globe say what happened.
const STATE: Record<AgentKind, string> = {
  ready: "ready",
  thinking: "thinking",
  working: "working",
  waiting: "waiting",
  done: "done",
  stuck: "stuck",
  stopped: "ready",
};

// How long the globe takes to fly from the start screen into the agent's header,
// matching the CSS transition.
const FLIGHT_MS = 950;
// On the start screen the focus frame rests on each suggestion this long, with a tag
// saying what it would look at.
const IDLE_LOOK_MS = 1550;
const IDLE_TAGS = ["Your workspace", "Your notes", "A plan you can edit"];
// The activity log is read again this often, for work that ran while this screen was open.
const REFRESH_MS = 30_000;

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function waitingOn(job: Job, approvals: Approval[]): number | null {
  const asked = new Set(job.steps.map((s) => s.request));
  const open = approvals.find((a) => a.status === "pending" && asked.has(a.id));
  return open ? Date.parse(open.created) : null;
}

function fromJob(job: Job, approvals: Approval[]): ShownTurn {
  return {
    steps: stepsOf(job, approvals),
    running: false,
    title: job.title ?? null,
    started: Date.parse(job.started),
    ended: job.ended ? Date.parse(job.ended) : null,
    cost: job.cost ?? null,
    meter: null,
    // A request from this job that is still open: the job is waiting on the operator.
    waitingSince: waitingOn(job, approvals),
  };
}

/** Now: the work on the left, the agent and the conversation on the right, and a
 *  focus frame over both that shows where the agent is looking. Before the first
 *  message it is a start screen, and the globe flies from there into the header. */
export function NowScreen({ draft, setDraft }: { draft: string; setDraft: (text: string) => void }) {
  const navigate = useNavigate();
  const chat = useChatStream();
  const state = useAgentState();
  const today = useJobsToday();
  const { approvals } = useApprovals();
  const ask = approvals.find((a) => a.status === "pending");
  const [theme, toggleTheme] = useTheme();
  const [now, setNow] = useState(() => new Date());
  const heard = voiceOf(state, today, now);
  // A turn run from this page stays done until the next one starts, so the result is
  // still there when you look back. The shared state turns ready after a few seconds.
  const kind = state.kind === "ready" && chat.startedAt !== null ? "done" : state.kind;

  const [jobs, setJobs] = useState<Job[]>([]);
  const loadJobs = useCallback(() => {
    api.activity().then(setJobs, () => undefined);
  }, []);
  useEffect(() => {
    loadJobs();
    const timer = setInterval(() => {
      loadJobs();
      setNow(new Date());
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [loadJobs]);
  // A finished turn is in the log from now on.
  useEffect(() => {
    if (!chat.sending) loadJobs();
  }, [chat.sending, loadJobs]);

  // An answer to an approval starts a turn this screen does not watch. When the agent's
  // reply to it lands, load the conversation and the log again so it shows here. Only on
  // a change in that count: reloading after an ordinary reply would replace the live
  // turn's steps with the plainer history.
  const followUps = approvals.filter((a) => a.follow_up !== null).length;
  useEffect(() => {
    if (followUps > 0 && !chat.sending) {
      void chat.reload();
      loadJobs();
    }
  }, [followUps]);

  const [liveEnded, setLiveEnded] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (chat.sending) {
      setSelected(null);
      setPicked(null);
      setLiveEnded(null);
    } else if (chat.startedAt) setLiveEnded(Date.now());
  }, [chat.sending, chat.startedAt]);

  const turns = useMemo(() => turnsFor(chat.messages, jobs), [chat.messages, jobs]);
  const chosen = selected ? jobs.find((j) => j.job === selected) : undefined;
  const latest = jobs.find((j) => j.steps.length > 0 && !j.unprompted);
  // Once the live turn is over, its record in the log is the fuller one: it also has the
  // steps that ran after the operator allowed them.
  const logged = !chat.sending ? [...turns.values()].at(-1) : undefined;
  const shown: ShownTurn | null = chosen
    ? fromJob(chosen, approvals)
    : logged
      ? fromJob(logged, approvals)
      : chat.startedAt
      ? {
          steps: decided(chat.toolCalls, approvals),
          running: chat.sending,
          title: chat.title,
          started: chat.startedAt,
          ended: liveEnded,
          cost: null,
          meter: meterFor(chat.usage),
          waitingSince: ask ? Date.parse(ask.created) : null,
        }
      : latest
        ? fromJob(latest, approvals)
        : null;

  // A job just done says how many actions it took and what they cost, counted from its
  // record once it is in the log, the same record the work area shows.
  const finished = logged ? fromJob(logged, approvals) : null;
  const voice =
    kind === "done" && chat.startedAt
      ? {
          ...heard,
          pill: "Done",
          say: finished
            ? doneLine(finished.steps.length, finished.meter?.cost ?? finished.cost)
            : doneLine(chat.toolCalls.length, meterFor(chat.usage).cost),
        }
      : heard;

  const empty = !chat.messages.length && !chat.historyLoading && !chat.sending;
  const [full, setFull] = useState(false);

  // The flight from the start screen: where the big globe was when the first message went.
  const root = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLSpanElement>(null);
  const [flight, setFlight] = useState<DOMRect | null>(null);
  const send = (text: string) => {
    const big = root.current?.querySelector(".start .globe");
    if (empty && big && !calm()) {
      setFlight(big.getBoundingClientRect());
    }
    void chat.send(text);
  };
  useLayoutEffect(() => {
    const box = root.current;
    const to = slot.current?.getBoundingClientRect();
    const flyer = box?.querySelector<HTMLCanvasElement>("canvas.fly");
    if (!flight || empty || !box || !to || !flyer) return;
    const at = box.getBoundingClientRect();
    const place = (r: { left: number; top: number; width: number; height: number }) =>
      Object.assign(flyer.style, {
        left: `${r.left - at.left}px`,
        top: `${r.top - at.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
      });
    // Jump to the start without animating, since the canvas may already have a size, and
    // make the browser take that in before the flight begins.
    flyer.style.transition = "none";
    place(flight);
    flyer.getBoundingClientRect();
    flyer.style.transition = "";
    let frame = requestAnimationFrame(() => place(to));
    const landed = setTimeout(() => setFlight(null), FLIGHT_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(landed);
    };
  }, [flight, empty]);

  // The focus frame follows the agent's attention, never the operator's clicks.
  const frame = useRef<HTMLDivElement>(null);
  const gaze = useRef<Gaze | null>(null);
  useEffect(() => {
    if (!root.current || !frame.current) return;
    const box = root.current;
    // The start screen's dot field lights up wherever the agent is looking.
    const light = ({ x, y }: { x: number; y: number }) => {
      const start = box.querySelector<HTMLElement>(".start");
      if (!start) return;
      const at = start.getBoundingClientRect();
      const origin = box.getBoundingClientRect();
      start.style.setProperty("--rx", `${x + origin.left - at.left}px`);
      start.style.setProperty("--ry", `${y + origin.top - at.top + start.scrollTop}px`);
    };
    const g = createGaze(box, frame.current, () => box.dataset.state ?? "ready", light);
    gaze.current = g;
    return () => g.dispose();
  }, []);
  const last = chat.messages[chat.messages.length - 1];
  const writing = !!(last?.inFlight && last.content);
  const step = chat.toolCalls.length;
  useEffect(() => {
    const g = gaze.current;
    const box = root.current;
    if (!g || !box) return;
    const find = (selector: string) => {
      const all = box.querySelectorAll(selector);
      return all[all.length - 1] ?? null;
    };
    if (full) return g.reset();
    if (empty) {
      // At rest on the start screen, the agent looks over the ways to begin.
      let k = 0;
      const look = () => {
        const rows = box.querySelectorAll(".sugg button");
        if (rows.length) g.aim(rows[k % rows.length], IDLE_TAGS[k % IDLE_TAGS.length]);
        k += 1;
      };
      const first = setTimeout(look, 80);
      const timer = setInterval(look, IDLE_LOOK_MS);
      return () => {
        clearTimeout(first);
        clearInterval(timer);
        g.reset();
      };
    }
    if (kind === "waiting" && ask) return g.aim(find(".ask"), "Needs you");
    if (kind === "thinking") return writing ? g.aim(find(".reply"), "Writing") : g.aim(find(".you"), "Reading your request");
    if (kind === "working" && step) {
      if (selected) return g.reset();
      const current = chat.toolCalls[step - 1];
      const chip = chipsFor(chat.toolCalls, true)[step - 1];
      if (current.name === "read" && current.outcome === "ok") return g.aim(find(".viewer .lines") ?? find(".viewer"), `Reading ${pathOf(current)}`);
      return g.aim(find(`.chips [data-step="${step}"]`), chip.label);
    }
    if (kind === "done") return g.aim(find(".done-row") ?? find(".reply"), "Done");
    g.reset();
  }, [kind, step, writing, ask, empty, full, selected, chat.toolCalls]);

  return (
    <div
      className={"hx" + (flight ? " flying" : "")}
      ref={root}
      data-mode={theme}
      data-state={STATE[kind]}
      data-view={empty ? "empty" : "run"}
      data-focus={ask && !empty ? "ask" : undefined}
      data-full={full || undefined}
    >
      <header className="topbar">
        <a className="brand" href="/" aria-label="Homunculus, Now">
          <DotGlobe className="markc" still />
          <span>Homunculus</span>
        </a>
        <nav className="main" aria-label="Main">
          <Link to="/" aria-current="page">
            Now
          </Link>
          <Link to="/?view=history">History</Link>
          <Link to="/memory/about">Memory</Link>
        </nav>
        <div className="tools">
          <Library
            jobs={jobs}
            open={(job, step) => {
              setSelected(job);
              setPicked(step);
            }}
          />
          {!empty && (
            <button type="button" className="tbtn focus-btn" aria-pressed={full} onClick={() => setFull(!full)}>
              {full ? "Show conversation" : "Focus"}
            </button>
          )}
          <button
            type="button"
            className="tbtn"
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            title={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          >
            <ThemeIcon light={theme === "light"} />
          </button>
          <p className="statepill" role="status">
            <i />
            <span>{voice.pill}</span>
          </p>
        </div>
      </header>

      {(empty || flight) && (
        <Start ambient={voice.meta} draft={draft} setDraft={setDraft} send={send} openSample={() => navigate("/logbook?sample=itinerary")} />
      )}

      {!empty && (
        <div className="now">
          {shown ? (
            <WorkArea turn={shown} picked={picked} pick={setPicked} key={chosen?.job ?? "live"} />
          ) : (
            <section className="workarea" aria-label="The work">
              <p className="empty-v">
                <span>The agent’s work shows here.</span>
              </p>
            </section>
          )}
          <div className="channel" aria-hidden="true" />
          <AgentPane
            ref={slot}
            messages={chat.messages}
            approvals={approvals}
            turns={turns}
            live={{ steps: chat.toolCalls, running: chat.sending }}
            selected={selected}
            select={(job) => {
              setSelected(job);
              setPicked(null);
            }}
            say={voice.say}
            ask={ask}
            composer={{ draft, setDraft, send, sending: chat.sending, stop: chat.cancel, label: "msg" }}
          />
        </div>
      )}

      <nav className="phonetabs" aria-label="Views">
        <Link to="/" aria-current="page">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="12" cy="12" r="8" />
            <circle cx="12" cy="12" r="2.5" />
          </svg>
          Now
        </Link>
        <Link to="/?view=history">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h10" />
          </svg>
          History
        </Link>
        <Link to="/memory/about">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M6 4h9l3 3v13H6z" />
            <path d="M9 11h6M9 15h6" />
          </svg>
          Memory
        </Link>
      </nav>

      {flight && <DotGlobe className="globe fly" />}
      <div className="reticle" ref={frame} aria-hidden="true">
        <div className="rf">
          <i />
          <i />
          <i />
          <i />
        </div>
        <b />
      </div>
    </div>
  );
}
