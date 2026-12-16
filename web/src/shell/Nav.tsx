import { ThemeSwitch } from "@/shell/ThemeSwitch";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useWaker } from "@/hooks/useWaker";
import type { WakerStatus } from "@/lib/api";
import { InstallButton } from "./InstallButton";
import { Mark } from "./Mark";
import { TAB_ICONS } from "./tabIcons";

export type Screen = "now" | "memory" | "history" | "console";

/** The bar across the top of every screen: the mark, the destinations, and the status pill. */
export function TopBar({
  current,
  pill,
  onLibrary,
  onHome,
}: {
  current: Screen;
  pill: string;
  onLibrary?: () => void;
  onHome?: () => void;
}) {
  const waker = useWaker();
  const [params] = useSearchParams();
  const run = params.get("run");
  const status = current === "now" ? pill : pillText(pill, waker.status);
  return (
    <header className="bar unified">
      <div className="bar-in">
        <Link className="wordmark" to="/" onClick={onHome} aria-label="Homunculus, home">
          <Mark />
          Homunculus
        </Link>
        <MainNav current={current} onHome={onHome} />
        <div className="view-tools">
          {onLibrary && (
            <button className="library-open" aria-label="Library" onClick={onLibrary} title="Search runs and files (⌘K)">
              Library <kbd>⌘K</kbd>
            </button>
          )}
          <Link className="focus-link" to={"/?view=focus" + (run ? "&run=" + encodeURIComponent(run) : "")}>
            Focus
          </Link>
          {current !== "now" && (
            <>
              <WakerControls waker={waker} />
              <InstallButton />
            </>
          )}
          <ThemeSwitch />
          <p className="status" id="status" role="status" data-status={status}>
            <span className="status-dot" aria-hidden="true" />
            <span id="status-text">{status}</span>
          </p>
        </div>
      </div>
    </header>
  );
}

/** Pause and Wake now. Without a waker on the server, nothing shows. Used in the top bar,
 *  and on a phone, where the bar has no room, under Activity's next wake-ups. */
export function WakerControls({ waker }: { waker: ReturnType<typeof useWaker> }) {
  const { status, pause, resume, wakeNow } = waker;
  if (!status) return null;
  return (
    <div className="waker" role="group" aria-label="Work on its own">
      <button type="button" className="btn btn--quiet" aria-pressed={status.paused} onClick={status.paused ? resume : pause}>
        {status.paused ? "Resume" : "Pause"}
      </button>
      <button type="button" className="btn btn--quiet" disabled={status.working} onClick={wakeNow}>
        Wake now
      </button>
    </div>
  );
}

/** The pill's words: what the agent is doing, including work on its own and a pause. */
function pillText(pill: string, status: WakerStatus | null): string {
  if (pill !== "Ready" || !status) return pill;
  if (status.working) return "Working on its own";
  return status.paused ? "Paused" : pill;
}

/** The top bar's destinations. */
export function MainNav({ current, onHome }: { current: Screen; onHome?: () => void }) {
  return (
    <nav className="nav" aria-label="Main">
      <Link to="/" onClick={onHome} aria-current={current === "now" ? "page" : undefined}>
        Now
      </Link>
      <Link to="/?view=history" aria-current={current === "history" ? "page" : undefined}>
        History
      </Link>
      <Link to="/memory/about" aria-current={current === "memory" ? "page" : undefined}>
        Memory
      </Link>
      <Link to="/chat" aria-current={current === "console" ? "page" : undefined}>
        Console
      </Link>
    </nav>
  );
}
/** The phone and tablet tab bar on screens other than Now. */
export function TabBar({ current }: { current: Screen }) {
  const navigate = useNavigate();
  return (
    <nav className="tabbar" aria-label="Views">
      <button type="button" aria-current={current === "now" ? "page" : undefined} onClick={() => navigate("/")}>
        {TAB_ICONS.now}
        <span>Now</span>
      </button>
      <button type="button" className="tab-side" onClick={() => navigate("/?view=history")}>
        {TAB_ICONS.activity}
        <span>History</span>
      </button>
      <button
        type="button"
        aria-current={current === "memory" ? "page" : undefined}
        onClick={() => navigate("/memory/about")}
      >
        {TAB_ICONS.memory}
        <span>Memory</span>
      </button>
    </nav>
  );
}
