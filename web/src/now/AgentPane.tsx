import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from "react";
import { askTitle } from "@/approvals/AskPanel";
import { useAsk } from "@/approvals/useAsk";
import type { ChatMessage } from "@/hooks/useChatStream";
import type { Approval, Job } from "@/lib/api";
import { argumentPairs, type ToolStep } from "@/lib/toolSteps";
import { MarkdownMessage } from "@/thread/Markdown";
import { DotGlobe } from "./DotGlobe";
import { SendIcon, StopIcon } from "./icons";
import { receiptOf, stepsOf, workedFor } from "./model";

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

// An argument's name as a field label: "send_to" reads "Send to".
const label = (name: string) => name[0].toUpperCase() + name.slice(1).replaceAll("_", " ");

// A value with spaces and no slashes reads as language, so it is set in the reading face;
// paths, addresses and other identifiers stay in mono.
const reads = (value: string) => /\s/.test(value.trim()) && !/[\\/]/.test(value);

// Arguments long enough to read as prose are shown as a quote, not a field.
const PROSE = new Set(["content", "body", "text", "message"]);
// On a phone or a short screen the approval card starts folded, so the conversation
// stays in view.
const SMALL_SCREEN = "(max-height: 760px), (max-width: 720px)";

interface ComposerProps {
  draft: string;
  setDraft: (text: string) => void;
  send: (text: string) => void;
  sending: boolean;
  stop: () => void;
  label: string;
}

/** The message box, on the start screen and under the conversation. Enter sends;
 *  Shift and Enter starts a new line. While a turn runs, its button stops the turn. */
export function Composer({ draft, setDraft, send, sending, stop, label }: ComposerProps) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);
  const submit = () => {
    const text = draft.trim();
    if (!text || sending) return;
    setDraft("");
    send(text);
  };
  return (
    <div className="box">
      <label className="visually-hidden" htmlFor={label}>
        Message
      </label>
      <textarea
        id={label}
        ref={box}
        rows={1}
        value={draft}
        placeholder="Ask, or add to the plan"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      {sending ? (
        <button className="sendb" type="button" aria-label="Stop this job" onClick={stop}>
          <StopIcon />
        </button>
      ) : (
        <button className="sendb" type="button" aria-label="Send" onClick={submit}>
          <SendIcon />
        </button>
      )}
    </div>
  );
}

/** A request that needs the operator, docked where the message box was. */
function Ask({ a }: { a: Approval }) {
  const { busy, error, holding, nudged, deny, done, holdProps } = useAsk(a, true);
  const [open, setOpen] = useState(() => !matchMedia(SMALL_SCREEN).matches);
  const handOff = a.kind === "hand off";
  const pairs = argumentPairs(a.arguments);
  const prose = pairs.find(([k]) => PROSE.has(k));
  const fields = pairs.filter((p) => p !== prose);
  return (
    <div className={"ask" + (open ? "" : " compact")} role="region" aria-label="Needs your approval">
      <h4>{askTitle(a)}</h4>
      <p className="asksum">
        {pairs.map(([k, v]) => `${label(k)} ${v}`).join(", ") || a.tool}.
        <button type="button" className="more" onClick={() => setOpen(true)}>
          Show details
        </button>
      </p>
      <dl>
        <div className="pair">
          <dt>Tool</dt>
          <dd>{a.tool}</dd>
        </div>
        {fields.map(([k, v]) => (
          <div key={k} className="pair">
            <dt>{label(k)}</dt>
            <dd className={reads(v) ? "lang" : undefined}>{v}</dd>
          </div>
        ))}
      </dl>
      {prose && <p className="body">{prose[1]}</p>}
      <div className="row2">
        {handOff ? (
          <button className="hold" type="button" disabled={busy} onClick={done}>
            <span>Mark as done</span>
          </button>
        ) : (
          <button className={"hold" + (holding ? " holding" : "")} type="button" disabled={busy} aria-keyshortcuts="O" {...holdProps}>
            <span>{nudged ? "Keep holding to allow" : "Hold to allow once"}</span>
          </button>
        )}
        <button className="deny" type="button" disabled={busy} aria-keyshortcuts={handOff ? undefined : "D"} onClick={deny}>
          {handOff ? "Don’t do it" : "Don’t allow"}
        </button>
      </div>
      <p className="notel">{handOff ? "Only you can do this." : "Nothing runs until you allow it."}</p>
      {error && <p className="notel bad">{error}</p>}
    </div>
  );
}

/** The row a finished turn leaves in the conversation; it opens that turn's work. */
function Worked({ text, time, pressed, onClick }: { text: string; time?: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" className="worked" aria-pressed={pressed} onClick={onClick}>
      <i className="sq" />
      <span>{text}</span>
      {time && <time>{time}</time>}
    </button>
  );
}

const hhmmss = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

interface AgentPaneProps {
  messages: ChatMessage[];
  approvals: Approval[];
  turns: Map<number, Job>;
  live: { steps: ToolStep[]; running: boolean };
  selected: string | null;
  select: (job: string | null) => void;
  say: string;
  ask: Approval | undefined;
  composer: ComposerProps;
}

/** The agent's side: who it is and what it is doing, the whole conversation, and the
 *  place to answer it. */
export const AgentPane = forwardRef<HTMLSpanElement, AgentPaneProps>(function AgentPane(
  { messages, approvals, turns, live, selected, select, say, ask, composer },
  slot,
) {
  const convo = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];
  // Follow the conversation as it grows, unless the operator has scrolled up to read.
  const pinned = useRef(true);
  useEffect(() => {
    const el = convo.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, last?.content, live.steps.length, ask?.id]);

  return (
    <section className="agentpane" aria-label="Conversation">
      <div className="presence">
        <span className="globe-slot" ref={slot}>
          <DotGlobe />
        </span>
        <div>
          <b>Homunculus</b>
          <span aria-live="polite">{say}</span>
        </div>
      </div>
      <div
        className="convo"
        ref={convo}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {messages.map((m, i) => {
          const receipt = m.notice ? receiptOf(m.content, approvals) : null;
          if (receipt)
            return (
              <div key={m.id} className={"done-row" + (receipt.ok ? "" : " declined")}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  {receipt.ok ? <path d="m5 12 5 5 9-10" /> : <path d="M6 6l12 12M18 6 6 18" />}
                </svg>
                <span>{receipt.text}</span>
                {receipt.at && <time>{hhmmss(receipt.at)}</time>}
              </div>
            );
          if (m.role === "user")
            return m.notice ? (
              <p key={m.id} className="notel">
                {m.content}
              </p>
            ) : (
              <p key={m.id} className="you">
                {m.content}
              </p>
            );
          const job = turns.get(i);
          const steps = job ? stepsOf(job) : [];
          const isLive = m.inFlight && i === messages.length - 1;
          return (
            <div key={m.id} className="turn">
              {job && steps.length > 0 && (
                <Worked
                  text={workedFor(steps, job.ended ? Date.parse(job.ended) - Date.parse(job.started) : 0)}
                  time={hhmm(job.started)}
                  pressed={selected === job.job}
                  onClick={() => select(selected === job.job ? null : job.job)}
                />
              )}
              {isLive && live.steps.length > 0 && (
                <Worked
                  text={`Working, ${live.steps.length} ${live.steps.length === 1 ? "action" : "actions"} so far`}
                  pressed={selected === null}
                  onClick={() => select(null)}
                />
              )}
              {m.retrying && <p className="notel">{m.retrying}</p>}
              {(m.content || isLive) && (
                <div className="reply">
                  {m.content && <MarkdownMessage text={m.content} />}
                  {isLive && <span className="caret" aria-hidden="true" />}
                </div>
              )}
              {m.limitNote && <p className="notel">{m.limitNote}</p>}
              {m.error && <p className="notel bad">{m.error}</p>}
            </div>
          );
        })}
      </div>
      <div className={"compose" + (ask ? " asking" : "")}>
        {ask && <Ask key={ask.id} a={ask} />}
        <Composer {...composer} />
      </div>
    </section>
  );
});
