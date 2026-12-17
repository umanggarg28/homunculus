import { DotGlobe } from "./DotGlobe";
import { Composer } from "./AgentPane";

// Pixel icons on a 3.6 unit grid, drawn as squares like everything of the agent's.
const PIXELS = {
  page: "3.4,1.6 7,1.6 10.6,1.6 14.2,1.6 3.4,5.2 14.2,5.2 17.8,5.2 3.4,8.8 17.8,8.8 3.4,12.4 10.6,12.4 14.2,12.4 17.8,12.4 3.4,16 17.8,16 3.4,19.6 7,19.6 10.6,19.6 14.2,19.6 17.8,19.6",
  list: "3.4,1.6 10.6,1.6 14.2,1.6 17.8,1.6 3.4,8.8 10.6,8.8 14.2,8.8 17.8,8.8 3.4,16 10.6,16 14.2,16",
  route: "17.8,3.4 14.2,7 3.4,10.6 10.6,10.6 7,14.2 3.4,17.8",
};

function Pixels({ of }: { of: keyof typeof PIXELS }) {
  return (
    <span className="tile" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor">
        {PIXELS[of].split(" ").map((xy) => {
          const [x, y] = xy.split(",");
          return <rect key={xy} x={x} y={y} width="2.8" height="2.8" />;
        })}
      </svg>
    </span>
  );
}

const SUGGESTIONS: { text: string; note: string; icon: keyof typeof PIXELS }[] = [
  { text: "List the files in my workspace.", note: "A quick look at what the agent can see", icon: "page" },
  { text: "Review my open tasks and suggest what to do next.", note: "Reads your notes, then proposes a plan", icon: "list" },
];

interface StartProps {
  ambient: string;
  draft: string;
  setDraft: (text: string) => void;
  send: (text: string) => void;
  openSample: () => void;
}

/** Now before the first message: the agent, one question, a few ways to begin. A
 *  suggestion fills the message box rather than sending, so it can be changed first. */
export function Start({ ambient, draft, setDraft, send, openSample }: StartProps) {
  return (
    <section className="start" aria-label="Start">
      <div className="in">
        <DotGlobe />
        <h1>What should we work on?</h1>
        {ambient && (
          <p className="ambient">
            <i />
            {ambient}
          </p>
        )}
        <div className="sugg">
          {SUGGESTIONS.map((s) => (
            <button
              type="button"
              key={s.text}
              onClick={() => {
                setDraft(s.text);
                document.querySelector<HTMLTextAreaElement>("#msg-start")?.focus();
              }}
            >
              <Pixels of={s.icon} />
              <span className="st">
                {s.text}
                <small>{s.note}</small>
              </span>
              <span className="go" aria-hidden="true">
                ↗
              </span>
            </button>
          ))}
          <button type="button" onClick={openSample}>
            <Pixels of="route" />
            <span className="st">
              Try the sample itinerary<small>A map, schedule and costs you can edit, then ask about</small>
            </span>
            <span className="go" aria-hidden="true">
              ↗
            </span>
          </button>
        </div>
        <Composer draft={draft} setDraft={setDraft} send={send} sending={false} stop={() => undefined} label="msg-start" />
      </div>
    </section>
  );
}
