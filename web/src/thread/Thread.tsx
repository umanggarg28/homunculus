import { repeatTitle } from "@/activity/duplicates";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Job } from "@/lib/api";
import { Link } from "react-router-dom";
import { MarkdownMessage } from "./Markdown";
import { useApprovals } from "@/hooks/useApprovals";
import { type useChatStream, type ChatMessage } from "@/hooks/useChatStream";
import { Composer } from "./Composer";
import { LiveView } from "./LiveView";
import { WorkCard } from "./WorkCard";

const hhmm = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : null;

// If you scrolled the thread in the last few seconds, new work does not pull you back
// mid-read; a chip offers to take you there instead.
const READING_MS = 5000;
function Message({
  m,
  children,
  shown,
  repeat,
}: {
  m: ChatMessage;
  children?: React.ReactNode;
  shown: boolean;
  repeat?: React.ReactNode;
}) {
  const time = hhmm(m.ts);
  if (m.notice) {
    return <p className="msg-note">{m.content}</p>;
  }
  if (m.role === "user") {
    return (
      <div className="msg-you" data-shown={shown}>
        {m.content}
      </div>
    );
  }
  const waiting = m.inFlight && !m.content;
  return (
    <div className="msg-it" data-duplicate={!!repeat}>
      {time && !m.inFlight && (
        <time className="turn-time" dateTime={m.ts}>
          {time}
        </time>
      )}
      {repeat}
      {waiting ? (
        <p className="msg-wait" aria-label="Thinking">
          <i />
          <i />
          <i />
        </p>
      ) : (
        m.content && <MarkdownMessage text={m.content} />
      )}
      {m.retrying && (
        <p className="msg-retry" role="status">
          {m.retrying}
        </p>
      )}
      {children}
      {m.limitNote && <p className="msg-note">{m.limitNote}</p>}
      {m.error && (
        <p className={m.error === "stopped" ? "msg-stopped" : "msg-error"}>
          {m.error === "stopped" ? "Stopped by you. Steps that already ran were not undone." : m.error}
        </p>
      )}
    </div>
  );
}

/** The conversation: your messages, the agent's replies, and under the reply being
 *  written, a card of the steps it took. The thread follows the work as it arrives
 *  unless you are reading further up. */
export function Thread({
  shown,
  repeated,
  hud,
  setHud,
  chat,
  draft,
  setDraft,
  onReview,
  ask,
}: {
  shown?: Job | null;
  repeated?: Job;
  hud: { step: number | null } | null;
  setHud: (value: { step: number | null } | null) => void;
  chat: ReturnType<typeof useChatStream>;
  draft: string;
  setDraft: (text: string) => void;
  onReview: () => void;
  ask: string | null;
}) {
  const { messages, toolCalls, sending, historyLoading, send, cancel, reload } = chat;
  const { approvals } = useApprovals();
  const thread = useRef<HTMLDivElement>(null);
  const readingAt = useRef(-Infinity);
  const [chip, setChip] = useState(false);
  // A decision on an approval starts a turn this screen does not watch. When the agent's
  // reply to it lands, load the conversation again so it shows here.
  const replies = approvals.filter((a) => a.follow_up !== null).length;
  useEffect(() => {
    if (replies > 0 && !sending) {
      setHud(null);
      reload();
    }
    // Only when the number of follow-ups changes: reloading after an ordinary reply
    // would replace the live turn's steps with the plainer history.
  }, [replies]);

  // Follow the action.
  const latest = `${messages.length}:${messages[messages.length - 1]?.content.length ?? 0}:${toolCalls.length}`;
  useLayoutEffect(() => {
    const el = thread.current;
    if (!el) return;
    if (performance.now() - readingAt.current < READING_MS) {
      const below = el.scrollHeight - el.scrollTop - el.clientHeight > 48;
      setChip(below && sending);
      return;
    }
    const target = shown && !sending ? el.querySelector<HTMLElement>("[data-shown=true]") : null;
    if (target) el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
    else el.scrollTop = el.scrollHeight;
    setChip(false);
  }, [latest, sending, shown?.job]);

  const reading = () => {
    readingAt.current = performance.now();
  };
  const backToLive = () => {
    readingAt.current = -Infinity;
    const el = thread.current;
    if (el)
      el.scrollTo({
        top: el.scrollHeight,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    setChip(false);
  };

  useEffect(() => {
    if (!hud) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open]") && setHud(null);
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [hud]);

  const lastReply = [...messages].reverse().find((m) => m.role === "assistant");
  const cardOn = toolCalls.length > 0 && lastReply && (sending || lastReply.ts) ? lastReply.id : null;
  const decisionShown =
    !sending &&
    toolCalls.length === 1 &&
    toolCalls[0].outcome === "waiting" &&
    approvals.some((a) => a.status === "pending" && a.tool === toolCalls[0].name && a.arguments === toolCalls[0].arguments);
  const shownTurn =
    shown && !sending
      ? messages.findIndex(
          (m, i) =>
            m.role === "user" &&
            m.content === shown.message &&
            messages[i + 1]?.content === shown.reply &&
            messages[i + 1]?.role === "assistant",
        )
      : -1;
  const empty = !historyLoading && messages.length === 0;

  return (
    <>
      <div
        className="thread"
        ref={thread}
        onWheel={reading}
        onTouchMove={reading}
        onKeyDown={(e) => ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key) && reading()}
      >
        {empty && (
          <div className="brief">
            <h2>What shall we work on?</h2>
            <p>Start with a goal. I’ll show the files I use and ask before taking actions that need your approval.</p>
          </div>
        )}
        {messages.map((m, i) => (
          <Message
            key={m.id}
            m={m}
            shown={shownTurn === i}
            repeat={
              repeated &&
              !sending &&
              m.id === lastReply?.id && (
                <>
                  <strong>{repeatTitle(messages[i - 1]?.content)}</strong>
                  <Link className="repeat-link" to={"/?run=" + encodeURIComponent(repeated.job)}>
                    No tools used · View matching reply from {hhmm(repeated.started)} ↗
                  </Link>
                </>
              )
            }
          >
            {m.id === cardOn && !decisionShown && (
              <WorkCard steps={toolCalls} running={sending} open={hud?.step ?? null} onOpen={(step) => setHud({ step })} />
            )}
          </Message>
        ))}
      </div>
      {ask && (
        <button type="button" className="ask-dock" onClick={onReview}>
          <span className="dock-title">{ask}</span>
          <span className="dock-cta">Review</span>
        </button>
      )}
      {chip && (
        <button type="button" className="live-chip" onClick={backToLive}>
          <span className="live-dot" aria-hidden="true" />
          {toolCalls.length ? `Live, step ${toolCalls.length}` : "Live"}
        </button>
      )}
      <Composer text={draft} setText={setDraft} sending={sending} onSend={send} onStop={cancel} />
      {hud && toolCalls.length > 0 && (
        <LiveView
          steps={toolCalls}
          running={sending}
          step={hud.step}
          onStep={(step) => setHud({ step })}
          onClose={() => setHud(null)}
        />
      )}
    </>
  );
}
