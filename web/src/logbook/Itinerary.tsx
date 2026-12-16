import { unparse } from "papaparse";
import { ArrowUp, FileCode2 } from "lucide-react";
import { exampleTable, type Grid } from "@/visuals/model";

const serialize = (grid: Grid) => unparse([grid.head, ...grid.rows], { newline: "\n" });

// A structured edit must round-trip all fields. Keep free-form messages and
// differently formatted CSV in the regular composer.
export function editableItinerary(grid: Grid, draft: string) {
  return (
    grid.origin === "Draft" &&
    grid.lat >= 0 &&
    grid.head.join(",") === exampleTable.split("\n")[0] &&
    grid.rows.every((r) => r[6] === grid.rows[0][6] && !r[2].includes("\n")) &&
    serialize(grid) === draft
  );
}

export function Itinerary({
  grid,
  selected,
  question,
  setQuestion,
  select,
  edit,
  source,
  clear,
  send,
}: {
  grid: Grid;
  selected: number;
  question: string;
  setQuestion: (v: string) => void;
  select: (i: number) => void;
  edit: (draft: string) => void;
  source: () => void;
  clear: () => void;
  send: () => void;
}) {
  const update = (i: number, column: number, value: string) => {
    const rows = grid.rows.slice();
    rows[i] = [...rows[i]];
    rows[i][column] = value;
    edit(serialize({ ...grid, rows }));
  };
  const valid = (cost: string) => /^\d+(\.\d*)?$/.test(cost) && Number.isFinite(+cost);
  const complete = grid.rows.every((r) => valid(r[5]));
  return (
    <section className="trip-edit" aria-labelledby="trip-heading">
      <h1 id="trip-heading">Edit your itinerary</h1>
      <p>Change an activity or cost. Select a stop to see it on the map.</p>
      <div className="trip-columns" aria-hidden="true">
        <span>Stop</span>
        <span>Activity</span>
        <span>Cost · {grid.rows[0][6]}</span>
      </div>
      {grid.rows.map(([day, city, activity, , , cost], i) => (
        <div key={i} className="trip-stop" data-picked={selected === i} onFocus={() => select(i)} onClick={() => select(i)}>
          <button aria-pressed={selected === i} aria-label={"Select " + city}>
            <span>{day}</span>
            {city}
          </button>
          <input aria-label={city + " activity"} value={activity} onChange={(e) => update(i, 2, e.target.value)} />
          <input
            aria-label={city + " cost"}
            inputMode="decimal"
            value={cost}
            aria-invalid={!valid(cost)}
            onChange={(e) => update(i, 5, e.target.value)}
          />
        </div>
      ))}
      {!complete && <p role="alert">Enter a nonnegative number for each cost.</p>}
      <label className="trip-question">
        Ask Homunculus
        <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about these stops…" />
      </label>
      <div className="trip-actions">
        <button onClick={source}>
          <FileCode2 /> Source
        </button>
        <button onClick={clear}>Clear sample</button>
        <button disabled={!complete || !question.trim()} onClick={send}>
          Send to Homunculus <ArrowUp />
        </button>
      </div>
      <small>Your question and table stay local until you send them.</small>
    </section>
  );
}
