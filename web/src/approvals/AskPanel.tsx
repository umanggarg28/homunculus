import { SymbolFor, stationFor } from "@/studio/Station";
import { useEffect, useRef } from "react";
import type { Approval } from "@/lib/api";
import { useApprovals } from "@/hooks/useApprovals";
import { HOLD_MS, useAsk } from "./useAsk";
import { argumentPairs } from "@/lib/toolSteps";
import { stepSubject } from "@/thread/steps";
import { focus } from "@/presence/focus";
import { firstWords } from "@/lib/outside";

const RECENT = 3;

const hhmm = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "";

/** A request in words: what would happen if you allowed it. */
export function askTitle(a: Approval): string {
  const what = stepSubject(a.arguments);
  if (a.kind === "hand off") return what ? `Over to you: ${a.tool} ${what}` : `Over to you: ${a.tool}`;
  const args = Object.fromEntries(argumentPairs(a.arguments));
  const verbs: Record<string, string> = { delete: "Delete", write: "Write", edit: "Edit", rename: "Rename" };
  if (verbs[a.tool] && args.path)
    return verbs[a.tool] + " " + args.path + (a.tool === "rename" && args.to ? " to " + args.to : "") + "?";
  if (a.tool.startsWith("send_") && args.to) {
    return "Send " + a.tool.slice(5).replaceAll("_", " ") + " to " + args.to + "?";
  }
  if (a.tool === "shell") return "Run this command?";
  return `Run ${a.tool}?`;
}

function pretty(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args), null, 2);
  } catch {
    return args;
  }
}

const DECIDED: Record<Approval["status"], string> = {
  pending: "Waiting",
  approved: "Allowed",
  denied: "Not allowed",
  done: "Done by you",
};

function Ask({ a, first }: { a: Approval; first: boolean }) {
  const { busy, error, note, setNote, holding, nudged, deny, done, holdProps } = useAsk(a, first);

  const handOff = a.kind === "hand off";
  const pairs = argumentPairs(a.arguments);
  // Collapse only a single, short argument already shown verbatim in the title.
  const [field, value] = pairs[0] ?? [];
  const simple =
    !handOff &&
    pairs.length === 1 &&
    value &&
    /^[!-~]{1,80}$/.test(value) &&
    ((a.tool === "delete" && field === "path") || (a.tool === "send_email" && field === "to")) &&
    askTitle(a).endsWith(" " + value + "?");
  const args = (
    <pre className="ask-args">
      <span className="lb-tool-name">
        {a.tool}
        {"\n"}
      </span>
      {pretty(a.arguments)}
    </pre>
  );
  return (
    <div className="ask-body is-new" data-approval={a.id}>
      <h3 className="ask-title">
        <SymbolFor name={stationFor({ name: a.tool, arguments: a.arguments })} />
        {askTitle(a)}
      </h3>
      <p className="ask-note">
        {handOff
          ? "Only you can do this. Mark it done when you have, with a note if it helps."
          : `Asked at ${hhmm(a.created)}. Nothing runs until you allow it.`}
      </p>
      {simple ? (
        <details className="ask-details">
          <summary>Details</summary>
          {args}
        </details>
      ) : (
        args
      )}
      <label className="visually-hidden" htmlFor={`note-${a.id}`}>
        {handOff ? "Note for the agent" : "Reason, if you don't allow it"}
      </label>
      <input
        id={`note-${a.id}`}
        className="ask-input"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={handOff ? "Note for the agent (optional)" : "Reason, if you don’t allow it (optional)"}
      />
      <div className="actions">
        {handOff ? (
          <button className="btn btn--ink" type="button" disabled={busy} onClick={done}>
            <span>Mark as done</span>
          </button>
        ) : (
          <button
            className={`btn btn--attn${holding ? " is-holding" : ""}${nudged ? " is-nudged" : ""}`}
            type="button"
            data-hold="once"
            disabled={busy}
            aria-keyshortcuts={first ? "O" : undefined}
            style={{ ["--hold" as string]: `${HOLD_MS}ms` }}
            {...holdProps}
          >
            <span className="hold-fill" aria-hidden="true" />
            <span>Hold to allow once</span>
            {first && (
              <span className="key-hint" aria-hidden="true">
                {nudged ? "Keep holding" : "Hold O"}
              </span>
            )}
          </button>
        )}
        <button
          className="btn"
          type="button"
          disabled={busy}
          aria-keyshortcuts={first && !handOff ? "D" : undefined}
          onClick={deny}
        >
          <span>{handOff ? "Don’t do it" : "Don’t allow"}</span>
          {first && !handOff && (
            <span className="key-hint" aria-hidden="true">
              Press D
            </span>
          )}
        </button>
      </div>
      {error && <p className="ask-error">{error}</p>}
    </div>
  );
}

/** What needs the operator's approval, with the most recent decisions under it. A new
 *  request gets a short spotlight so the operator can find the decision. */
export function AskPanel() {
  const { approvals } = useApprovals();
  const pending = approvals.filter((a) => a.status === "pending");
  const recent = approvals.filter((a) => a.status !== "pending").slice(0, RECENT);
  const known = useRef<Set<string> | null>(null);
  // Now mounts the decision panel only once a request arrives. Move focus off
  // the empty composer without interrupting someone who is typing a new draft.
  useEffect(() => {
    const active = document.activeElement;
    if (
      pending.length &&
      active instanceof HTMLTextAreaElement &&
      active.id === "msg" &&
      !active.value &&
      !matchMedia("(max-width:48rem)").matches
    )
      document.getElementById("ask-h")?.focus({ preventScroll: true });
  }, [pending[0]?.id]);

  useEffect(() => {
    const ids = new Set(pending.map((a) => a.id));
    // The first list is what was already waiting, so it does not count as new.
    const fresh = known.current ? [...ids].some((id) => !known.current?.has(id)) : false;
    known.current = ids;
    if (!fresh) return;
    const phone = matchMedia("(max-width: 48rem)").matches;
    const panel = document.getElementById("ask-panel");
    if (!phone) {
      panel?.scrollIntoView({ block: "start" });
      const active = document.activeElement;
      if (active === document.body || (active instanceof HTMLTextAreaElement && active.id === "msg" && !active.value))
        panel?.querySelector<HTMLElement>("#ask-h")?.focus({ preventScroll: true });
    }
    focus("ask", 4000, [phone ? document.querySelector(".ask-dock") : panel, document.querySelector(".thread")]);
  }, [pending.map((a) => a.id).join()]);

  return (
    <>
      <div className="panel-head">
        <h2 id="ask-h" tabIndex={-1}>
          Needs approval
        </h2>
        {pending.length !== 1 && <span className="note">{pending.length ? `${pending.length} waiting` : "All clear"}</span>}
      </div>
      {pending.length ? (
        pending.map((a, i) => <Ask key={a.id} a={a} first={i === 0} />)
      ) : (
        <div className="ask-body">
          <p className="ask-note">Nothing needs approval right now.</p>
        </div>
      )}
      {recent.length > 0 && (
        <>
          <h3 className="ask-sub">Recently decided</h3>
          <ul className="list decided">
            {recent.map((a) => (
              <li key={a.id}>
                <span className="name">{askTitle(a)}</span>
                <span className="fig">
                  {DECIDED[a.status]} {hhmm(a.decided)}
                </span>
                <span className="line">
                  {a.result
                    ? `Result: ${firstWords(a.result)}`
                    : a.note
                      ? `Note: ${a.note}`
                      : a.follow_up === "replied"
                        ? "The agent replied in the conversation."
                        : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
