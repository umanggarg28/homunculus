import { Logbook } from "@/logbook/Logbook";
import { Focus } from "@/focus/Focus";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { History } from "@/activity/History";
import { ActivityPanel } from "@/activity/ActivityPanel";
import { AskPanel, askTitle } from "@/approvals/AskPanel";
import { useApprovals } from "@/hooks/useApprovals";
import { useAgentState, type AgentKind } from "@/state/agentState";
import { useJobsToday } from "@/hooks/useJobsToday";
import { earlierReply } from "@/activity/duplicates";
import { Studio } from "@/studio/Studio";
import { useChatStream } from "@/hooks/useChatStream";
import type { Job } from "@/lib/api";
import { listenForUnfocus, unfocus } from "@/presence/focus";
import { Thread } from "@/thread/Thread";
import { TopBar } from "./Nav";
import { playOpening } from "./opening";
import { TAB_ICONS } from "./tabIcons";
import { voiceOf } from "./voice";

// The screen's data-state, which the design's CSS reads: the
// status dot and the live activity row all follow it.
export const SCREEN_STATE: Record<AgentKind, string> = {
  ready: "idle",
  thinking: "working",
  working: "working",
  waiting: "waiting",
  done: "done",
  stuck: "stuck",
  stopped: "idle",
};

type View = "chat" | "side";

/** The console's one screen: a top bar with the status pill, the conversation in the
 *  main column, and what needs approval and what the agent did
 *  beside it. Below 48rem the two columns share the screen through a tab bar. */
export function Shell({ draft, setDraft }: { draft: string; setDraft: React.Dispatch<React.SetStateAction<string>> }) {
  const state = useAgentState();
  const today = useJobsToday();
  const firstAsk = useApprovals().approvals.find((a) => a.status === "pending");
  const [now, setNow] = useState(() => new Date());
  const voice = voiceOf(state, today, now);
  // Another screen's Activity tab arrives here asking for the side view.
  const location = useLocation();
  const history = new URLSearchParams(location.search).get("view") === "history";
  const arrival = location.state as { view?: View } | null;
  const [view, setView] = useState<View>(arrival?.view ?? "chat");
  const navigate = useNavigate();
  const chat = useChatStream();
  useEffect(() => {
    setView(history ? "side" : "chat");
  }, [history]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [query, filter] = useState("");
  const [autonomous, setAutonomous] = useState(false);
  const visible = history
    ? jobs.filter(
        (j) =>
          (!autonomous || j.unprompted) &&
          (!query ||
            [j.message, j.reason, j.reply, ...j.steps.map((s) => s.name + " " + s.arguments)]
              .join(" ")
              .toLowerCase()
              .includes(query.toLowerCase())),
      )
    : jobs;
  const [selected, select] = useState<string | null>(null);
  const [initialStep, setInitialStep] = useState<number | null>(null);
  // Keep the last result visible across replies that used no tools.
  const latest = jobs.find((j) => j.steps.length > 0) ?? null;
  const [replay, setReplay] = useState<Job | null>(null);
  const [hud, setHud] = useState<{ step: number | null } | null>(null);

  const addToDraft = (text: string) => {
    if (history) navigate("/chat");
    setDraft((before) => before + (before && !/\s$/.test(before) ? " " : "") + text);
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLTextAreaElement>("#msg");
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    });
  };
  useEffect(() => {
    if (chat.sending || firstAsk) setReplay(null);
    if (chat.sending) setHud(null);
  }, [chat.sending, firstAsk]);
  // The greeting follows the clock, so check it now and then.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => playOpening(), []);
  useEffect(() => listenForUnfocus(), []);
  // The top bar sits outside the app grid, and its status dot follows the state too.
  const screenState = SCREEN_STATE[state.kind];
  useEffect(() => {
    document.documentElement.dataset.state = screenState;
  }, [screenState]);
  const switchView = (next: View) => {
    if (next === "chat" && history) navigate("/chat");
    if (next === "side" && !history) navigate("/?view=history");
    if (next === view) return;
    // A spotlight belongs to the view it was lit in.
    unfocus();
    const apply = () => setView(next);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm || !document.startViewTransition) return apply();
    // A short crossfade with a slight slide in the direction you moved.
    document.documentElement.dataset.dir = next === "side" ? "fwd" : "back";
    document.startViewTransition(apply);
  };

  const review = () => {
    if (matchMedia("(max-width:48rem)").matches) switchView("side");
    else {
      const panel = document.getElementById("ask-panel");
      panel?.scrollIntoView({ block: "start" });
      panel?.focus();
    }
  };
  const waiting = state.pending > 0;
  const lastMessage = chat.messages[chat.messages.length - 1];
  const lastRequest = [...chat.messages].reverse().find((message) => message.role === "user");

  const params = new URLSearchParams(location.search);
  if (
    location.pathname !== "/chat" &&
    !history &&
    !params.has("example") &&
    !["console", "focus"].includes(params.get("view") || "")
  )
    return <Logbook chat={chat} draft={draft} setDraft={setDraft} add={addToDraft} pending={firstAsk} />;
  if (params.get("view") === "focus")
    return (
      <Focus
        key={params.get("demo")}
        demo={params.get("demo") === "1"}
        chat={chat}
        draft={draft}
        setDraft={setDraft}
        add={addToDraft}
        pending={firstAsk}
      />
    );
  return (
    <>
      <a className="skip" href="#ask-panel" hidden={!waiting}>
        Skip to what needs approval
      </a>
      <TopBar current={history ? "history" : "console"} pill={voice.pill} />

      <div
        className="app no-rail"
        id="now"
        data-history={history}
        data-state={SCREEN_STATE[state.kind]}
        data-ask={waiting ? "yes" : undefined}
        data-view={view}
      >
        <main className="center panel col" aria-labelledby="stage-h">
          <header className="stage">
            <h1 id="stage-h">Conversation</h1>
            <p className="say-meta" aria-live="polite">
              {waiting ? null : chat.sending ? voice.say : voice.meta}
            </p>
          </header>
          <Thread
            shown={firstAsk || hud ? null : (replay ?? (!chat.toolCalls.length ? latest : null))}
            repeated={
              jobs[0]?.message === lastRequest?.content && jobs[0]?.reply === lastMessage?.content
                ? earlierReply(jobs[0], jobs)
                : undefined
            }
            chat={chat}
            draft={draft}
            setDraft={setDraft}
            ask={firstAsk ? askTitle(firstAsk) : null}
            onReview={review}
            hud={hud}
            setHud={(next) => {
              setReplay(null);
              setHud(next);
            }}
          />
        </main>

        {history && !replay && !firstAsk && !chat.sending ? (
          <History
            jobs={jobs}
            visible={visible}
            autonomous={autonomous}
            setAutonomous={setAutonomous}
            query={query}
            selected={selected}
            select={select}
            replay={(job, index) => {
              setInitialStep(index);
              setReplay(job);
            }}
          />
        ) : (
          <Studio
            initialStep={initialStep}
            request={lastRequest?.content}
            reply={lastMessage?.role === "assistant" && !lastMessage.inFlight ? lastMessage.content : undefined}
            latest={latest}
            key={replay?.job ?? "now"}
            steps={chat.toolCalls}
            draft={draft}
            addToDraft={addToDraft}
            running={chat.sending}
            approval={firstAsk}
            review={review}
            hud={hud}
            onPick={(step) => setHud({ step })}
            replay={replay}
            onExit={() => setReplay(null)}
          />
        )}
        <aside className="side col" aria-label="Needs approval and activity">
          <section className="panel ask-panel" id="ask-panel" aria-labelledby="ask-h" tabIndex={-1}>
            <AskPanel />
          </section>
          <section className="panel" aria-labelledby="act-h">
            <ActivityPanel
              onJobs={setJobs}
              history={history}
              visible={visible}
              query={query}
              filter={filter}
              selected={visible.some((j) => j.job === selected) ? selected : visible[0]?.job}
              onInspect={
                history && !chat.sending && !waiting
                  ? (job) => {
                      setHud(null);
                      setReplay(null);
                      select(job?.job ?? null);
                    }
                  : undefined
              }
              onReplay={
                chat.sending || waiting
                  ? undefined
                  : (job) => {
                      setHud(null);
                      setInitialStep(null);
                      setReplay(job);
                      if (matchMedia("(max-width:48rem)").matches) switchView("chat");
                    }
              }
            />
          </section>
        </aside>

        <nav className="tabbar" aria-label="Views">
          <button type="button" aria-current={view === "chat" ? "page" : undefined} onClick={() => switchView("chat")}>
            {TAB_ICONS.now}
            <span>Now</span>
          </button>
          <button
            type="button"
            className="tab-side"
            aria-current={view === "side" ? "page" : undefined}
            data-badge={waiting ? "" : undefined}
            onClick={() => switchView("side")}
          >
            {TAB_ICONS.activity}
            <span>History</span>
          </button>
          <button type="button" onClick={() => navigate("/memory/about")}>
            {TAB_ICONS.memory}
            <span>Memory</span>
          </button>
        </nav>
      </div>
    </>
  );
}
