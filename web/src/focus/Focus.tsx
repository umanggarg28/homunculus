import { ThemeSwitch } from "@/shell/ThemeSwitch";
import { useState, useEffect, useRef, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { useChatStream } from "@/hooks/useChatStream";
import type { Approval, Job } from "@/lib/api";
import { api } from "@/lib/api";
import { type ToolStep, argumentPairs } from "@/lib/toolSteps";
import { AskPanel } from "@/approvals/AskPanel";
import { WorkSurface } from "@/studio/WorkSurface";
import { projectRun } from "@/studio/resources";
import { stepWords } from "@/thread/steps";
import { Composer } from "@/thread/Composer";
import { MarkdownMessage } from "@/thread/Markdown";
import { Mark } from "@/shell/Mark";
import { brief, notes, sample } from "./sample";

interface Props {
  chat: ReturnType<typeof useChatStream>;
  draft: string;
  setDraft: (text: string) => void;
  add: (text: string) => void;
  pending?: Approval;
  demo: boolean;
}
const number = (i: number) => String(i + 1).padStart(2, "0");
function label(step: ToolStep) {
  const args = Object.fromEntries(argumentPairs(step.arguments));
  return args.path === "." ? "Workspace" : args.path || args.command || args.url || step.name;
}

function Paper({ step, onClick }: { step: ToolStep; onClick: () => void }) {
  const args = Object.fromEntries(argumentPairs(step.arguments));
  const text = step.name === "write" ? args.content || step.result : step.result;
  return (
    <button className="peripheral" onClick={onClick} title={"Inspect " + label(step)}>
      <small>{label(step)}</small>
      {text
        .slice(0, 1300)
        .split("\n")
        .slice(0, 14)
        .map((s, i) => {
          const line = s.replace(/^\d+\t/, "");
          return line.startsWith("# ") ? <b key={i}>{line.slice(2)}</b> : <span key={i}>{line.replace(/^## /, "")}</span>;
        })}
    </button>
  );
}

export function Focus({ chat, draft, setDraft, add, pending, demo }: Props) {
  const navigate = useNavigate();
  const runId = new URLSearchParams(location.search).get("run");
  const home = runId ? "/?view=logbook&run=" + encodeURIComponent(runId) : "/";
  const [recent, setRecent] = useState<Job | null>(null);
  const [cursor, seek] = useState<number | null>(demo ? 3 : null);
  const [playing, play] = useState(false);
  const [open, toggle] = useState(false);
  const [raw, setRaw] = useState(false);
  const [comparison, compare] = useState<number | null>(null);
  const [zoom, detail] = useState(false);
  const [seePrompt, prompt] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const chatLog = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const example = demo && !pending && !chat.sending;
  useEffect(() => {
    if (example || chat.sending) return;
    let live = true;
    const load = () =>
      api
        .activity()
        .then((list) => {
          if (live) setRecent((runId ? list.find((j) => j.job === runId) : list[0]) ?? null);
        })
        .catch(() => {});
    load();
    const id = setInterval(load, 10000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [example, chat.sending, pending?.id, runId]);
  useEffect(() => {
    if (chat.sending && runId) navigate("/?view=focus", { replace: true });
  }, [chat.sending, runId, navigate]);
  const recorded =
    !example &&
    !chat.sending &&
    (runId ||
      (!chat.toolCalls.length && !chat.messages[chat.messages.length - 1]?.ts) ||
      recent?.notice ||
      recent?.unprompted)
      ? recent
      : null;
  const steps = useMemo(
    () => (example ? sample : recorded ? recorded.steps.map((s) => ({ ...s, durationMs: 0 })) : chat.toolCalls),
    [example, recorded, chat.toolCalls],
  );
  const last = steps.length - 1;
  const at = Math.min(last, cursor ?? last);
  const step = steps[at];
  const current = chat.messages[chat.messages.length - 1];
  const question = example
    ? brief
    : recorded
      ? recorded.reason || recorded.message
      : [...chat.messages].reverse().find((m) => m.role === "user")?.content;
  const response = recorded ? recorded.reply : current?.role === "assistant" ? current.content || current.error : "";
  const name = step ? label(step) : "";
  const note = example ? notes[at] : null;
  const run = useMemo(() => projectRun(steps, at), [steps, at]);
  const { resources, sequence } = run;
  const others = resources
    .filter((r, i) => i !== sequence[at] && !r.deleted)
    .sort((a, b) => b.visits[b.visits.length - 1] - a.visits[a.visits.length - 1])
    .slice(0, 3);
  const inspect = (i: number) => {
    compare(null);
    play(false);
    seek(i === last ? null : i);
    prompt(false);
  };
  const show = (i: number) => {
    inspect(i);
    rail.current?.querySelectorAll("button")[i]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  useEffect(() => {
    if (!playing) return;
    if (at === last) {
      play(false);
      return;
    }
    const timer = setTimeout(() => seek(at + 1), 3000);
    return () => clearTimeout(timer);
  }, [at, last, playing]);
  useEffect(() => {
    if (chat.sending || pending) {
      compare(null);
      seek(null);
      play(false);
      dialog.current?.close();
      prompt(false);
      detail(false);
      toggle(false);
    }
  }, [chat.sending, pending?.id]);
  useEffect(() => {
    if (!example) {
      seek(null);
      compare(null);
      play(false);
    }
  }, [recorded?.job, example]);
  useEffect(() => {
    setRaw(false);
    rail.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [at]);
  useEffect(() => {
    if (open && chatLog.current) chatLog.current.scrollTop = chatLog.current.scrollHeight;
  }, [open, current?.content]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || dialog.current?.open || pending) return;
      if (e.key === "Escape") {
        compare(null);
        toggle(false);
        detail(false);
        prompt(false);
      }
      if (e.key === "ArrowLeft" && at > 0) inspect(at - 1);
      if (e.key === "ArrowRight" && at < last) inspect(at + 1);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  const exit = () => {
    compare(null);
    play(false);
    seek(null);
    navigate("/?view=focus", { replace: true });
  };
  const send = (text: string) => {
    if (example) exit();
    chat.send(text);
  };
  const state = step
    ? step.outcome === "ok"
      ? stepWords(step).title
      : step.outcome === "waiting"
        ? "Approval requested"
        : "Step failed"
    : "";
  const info = note?.text || (at === last && response ? response : state);
  const active = chat.sending && cursor === null;
  const other = comparison === null ? undefined : steps[comparison];
  const compareWith = (i: number) => {
    play(false);
    detail(false);
    compare(i);
  };
  const previous = others[0]?.visits.slice(-1)[0];

  const find = () => {
    const mark = canvas.current?.querySelector("mark");
    if (mark) {
      mark.scrollIntoView({ block: "nearest" });
      mark.animate([{ backgroundColor: "var(--glint)" }, { backgroundColor: "var(--wash)" }], { duration: 550 });
    } else canvas.current?.querySelector<HTMLButtonElement>(".surface header button")?.click();
  };
  return (
    <main className="vision" data-zoom={zoom} data-compare={!!other} data-demo={example}>
      <header className="vision-bar">
        <Link to="/" className="wordmark">
          <Mark />
          Homunculus
        </Link>
        <span className="v-divider" />
        <Link className="focus-link" to={home}>
          Now
        </Link>
        <button className="v-brief" onClick={() => prompt(!seePrompt)} aria-expanded={seePrompt}>
          {question || "New task"} <span>⌄</span>
        </button>
        <div className="vision-actions">
          <ThemeSwitch />
          {example ? <button onClick={exit}>Exit example</button> : <Link to="/?view=focus&demo=1">Example</Link>}
          <button onClick={() => toggle(!open)} aria-expanded={open}>
            Conversation
          </button>
          <Link to={home} title="Return to workspace" aria-label="Exit focus view">
            <svg viewBox="0 0 24 24" width="18" fill="none" stroke="currentColor" strokeWidth="1.7">
              <path d="M9 3v6H3m12-6v6h6M9 21v-6H3m12 6v-6h6" />
            </svg>
          </Link>
        </div>
        {seePrompt && (
          <div className="full-brief">
            <small>Request</small>
            <p>{question || "Ask Homunculus to begin."}</p>
          </div>
        )}
      </header>
      <section className="focus-space" aria-label="Shared workspace">
        {pending ? (
          <div className="decision-focus" id="ask-panel">
            <AskPanel />
          </div>
        ) : step ? (
          <div className="focus-layout">
            {other && (
              <div className="comp-sheet">
                <div className="paper-tools">
                  <span>Earlier · {number(comparison!)}</span>
                  <button onClick={() => compare(null)}>Close comparison ×</button>
                </div>
                <WorkSurface
                  step={other}
                  title={label(other)}
                  outcome={other.outcome === "ok" ? other.name : other.outcome}
                  add={example ? undefined : add}
                />
              </div>
            )}
            <div className="source-pile">
              {others.length > 0 ? (
                <>
                  <small>Earlier in this run</small>
                  <div className="paper-stack">
                    {others.map((r) => {
                      const i = r.visits[r.visits.length - 1];
                      return <Paper key={i} step={steps[i]} onClick={() => show(i)} />;
                    })}
                  </div>
                  <button className="pile-open" onClick={() => show(others[0].visits.slice(-1)[0])}>
                    ← {others[0].name}
                  </button>
                  <button className="compare-trigger" onClick={() => compareWith(previous)}>
                    Compare side by side
                  </button>
                </>
              ) : (
                <div className="prompt-slip">
                  <small>{recorded?.unprompted ? "Wake-up" : "Your request"}</small>
                  <p>{question}</p>
                </div>
              )}
            </div>
            <div ref={canvas} className="focal-sheet">
              <div className="paper-tools">
                <span>
                  {number(at)} / {number(last)}
                </span>
                <button
                  onClick={() => {
                    compare(null);
                    detail(!zoom);
                  }}
                >
                  {zoom ? "Zoom out" : "Zoom in"}
                </button>
                <button
                  onClick={() => {
                    play(false);
                    setRaw(false);
                    dialog.current?.showModal();
                  }}
                >
                  Inspect ↗
                </button>
              </div>
              <WorkSurface
                key={at + ":" + name}
                step={step}
                title={name}
                outcome={step.outcome === "ok" ? step.name : step.outcome}
                add={example ? undefined : add}
                highlight={note?.quote}
              />
            </div>
            <div className="finding" key={at} aria-live="polite">
              <small>
                {example
                  ? "Example · " + step.name
                  : active
                    ? "Latest action"
                    : at === last && response
                      ? "Homunculus"
                      : "Recorded action"}
              </small>
              <p>{info}</p>
              {note?.quote && <button onClick={find}>↙ View passage</button>}
              {!example && response && at === last && <button onClick={() => toggle(true)}>Full reply ↗</button>}
              {chat.sending && cursor !== null && <button onClick={() => inspect(last)}>Follow live</button>}
            </div>
          </div>
        ) : (
          <div className="focus-empty">
            <h1>{active ? "Working on your request" : response ? "Homunculus" : "What shall we work on?"}</h1>
            <p>{response || question || "Ask a question or open the example above."}</p>
          </div>
        )}
        {open && (
          <aside className="focus-chat">
            <header>
              <b>Conversation</b>
              <button onClick={() => toggle(false)}>Close</button>
            </header>
            <div ref={chatLog}>
              {example ? (
                <>
                  <p>{brief}</p>
                  <p>{notes[at]?.text}</p>
                </>
              ) : (
                chat.messages.map((m) => (
                  <div className={"v-" + m.role} key={m.id}>
                    <small>{m.role === "user" ? "You" : "Homunculus"}</small>
                    <MarkdownMessage text={m.error || m.content || "Working…"} />
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </section>
      <footer className="focus-controls">
        {!pending && step && (
          <div className="focus-time">
            {last > 0 && (
              <button
                className="play-run"
                onClick={() => {
                  compare(null);
                  if (at === last) seek(0);
                  play(!playing);
                }}
              >
                {playing ? "Ⅱ Pause" : at === last ? "↻ Replay" : "▶ Play"}
              </button>
            )}
            <div className="focus-rail" ref={rail}>
              {steps.map((s, i) => (
                <button
                  key={i}
                  aria-current={at === i ? "step" : undefined}
                  onClick={() => inspect(i)}
                  title={stepWords(s).title}
                >
                  <i />
                  {s.name} <b>{label(s)}</b>
                </button>
              ))}
            </div>
          </div>
        )}
        {!example && other && step && (
          <button
            className="pair-draft"
            onClick={() => add("Compare " + JSON.stringify(label(other)) + " with " + JSON.stringify(name) + ". ")}
          >
            Ask about both files ↗
          </button>
        )}
        <div className="focus-compose">
          {example ? (
            <button className="try-live" onClick={exit}>
              <span>{draft || "Try this with your own request"}</span>
              <b>Go live ↗</b>
            </button>
          ) : (
            <Composer sending={chat.sending} text={draft} setText={setDraft} onSend={send} onStop={chat.cancel} />
          )}
        </div>
      </footer>
      <dialog ref={dialog} className="focus-raw">
        <header>
          <strong>{name}</strong>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <button onClick={() => setRaw(!raw)}>{raw ? "Show result" : "Show tool arguments"}</button>
        <pre>{raw ? step?.arguments : step?.result}</pre>
      </dialog>
    </main>
  );
}
