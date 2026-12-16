import { lazy, Suspense, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import type { Grid } from "./model";
const World = lazy(() => import("./Map"));
type Props = {
  data: Grid;
  viewName?: string;
  onView?: (name: string) => void;
  add?: (s: string) => void;
  compact?: boolean;
  current?: number;
  change?: (n: number) => void;
};
export function GridView({ data, add, compact, current, change, viewName, onView }: Props) {
  const { head, rows, metrics, time, lat, label, agent, origin } = data;
  const options = [
    lat >= 0 && "Map",
    agent >= 0 && "By agent",
    time >= 0 && "Schedule",
    metrics.length > 0 && "Chart",
    "Table",
  ].filter(Boolean) as string[];
  const [localView, setView] = useState(options[0]);
  const mode = viewName ?? localView;
  const view = options.includes(mode) ? mode : options[0];
  const [local, setLocal] = useState(0);
  const selected = current ?? local;
  const select = change ?? setLocal;
  const [metric, setColumn] = useState(metrics[0]);
  const column = metrics.includes(metric) ? metric : metrics[0];
  const row = Math.min(selected, rows.length - 1);
  const values = rows.map((r) => +r[column]);
  const lo = Math.min(0, ...values),
    hi = Math.max(0, ...values),
    range = hi - lo || 1;
  const isCost = column != null && /^(price|cost|amount|budget|spend)([ _(]|$)/i.test(head[column]);
  const unit = head.findIndex((c) => /^(currency|unit)$/i.test(c));
  const canSum =
    isCost &&
    (unit < 0 || rows.every((r) => r[unit] === rows[0][unit])) &&
    !rows.some((r) => r.some((s) => /^(sub)?total$/i.test(s.trim())));
  const total = canSum ? values.reduce((t, v) => t + v, 0) : null;
  const display = (n: number) => Number(n.toPrecision(12)).toLocaleString(undefined, { maximumFractionDigits: 6 });
  const format = (n: number, i: number) => display(n) + (unit >= 0 ? " " + rows[i][unit] : "");
  const detail = rows[row]
    .filter((_, k) => ![lat, data.lon, label, column, unit, ...(view === "Map" ? [] : [time])].includes(k))
    .join(" · ");
  const quote = JSON.stringify(origin) + " · " + head.map((name, i) => name + " " + JSON.stringify(rows[row][i])).join(", ");

  const count = compact ? 24 : 60;
  const offset = Math.floor(row / count) * count;
  const visible = rows.slice(offset, offset + count).map((r, i) => ({ r, i: i + offset }));
  const groups = Array.from(new Set(visible.map(({ r }) => r[agent])));
  const labelOf = (r: string[]) => r[label] || "(blank)";
  return (
    <section className="viz-data" aria-label={"Data from " + origin}>
      <div className="viz-controls">
        {options.map((name) => (
          <button key={name} aria-pressed={view === name} onClick={() => (onView ?? setView)(name)}>
            {name}
          </button>
        ))}
        {metrics.length > 1 && (
          <select aria-label="Numeric column" value={column} onChange={(e) => setColumn(+e.target.value)}>
            {metrics.map((i) => (
              <option key={i} value={i}>
                {head[i]}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="viz-readout">
        <strong>{labelOf(rows[row])}</strong>
        {column != null && (
          <b>
            {unit < 0 ? head[column] + " " : ""}
            {format(values[row], row)}
          </b>
        )}
        {total != null && Number.isFinite(total) && (
          <span>
            Total {display(total)} {unit >= 0 ? rows[0][unit] : ""}
          </span>
        )}
      </div>
      <div className="viz-scroll">
        {view === "Map" ? (
          <>
            <Suspense fallback={<p>Loading map…</p>}>
              <World data={data} row={row} select={select} />
            </Suspense>
            <small>
              {time >= 0 ? "Stops in row order · " : ""}
              {rows[row][lat]}, {rows[row][data.lon]} · Natural Earth
            </small>
          </>
        ) : view === "Table" ? (
          <table>
            <thead>
              <tr>
                {head.map((name) => (
                  <th key={name}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map(({ r, i }) => (
                <tr key={i} data-picked={row === i} onClick={() => select(i)}>
                  {r.map((value, k) => (
                    <td key={k}>{k === 0 ? <button onClick={() => select(i)}>{value || "(blank)"}</button> : value}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : view === "By agent" ? (
          groups.map((person) => (
            <div className="viz-lane" key={person}>
              <strong>{person || "Unassigned"}</strong>
              {visible
                .filter(({ r }) => r[agent] === person)
                .map(({ r, i }) => (
                  <button key={i} aria-pressed={row === i} onClick={() => select(i)}>
                    {r.filter((_, k) => k !== agent).join(" · ")}
                  </button>
                ))}
            </div>
          ))
        ) : (
          visible.map(({ r, i }) =>
            view === "Chart" ? (
              <button className="viz-bar" key={i} onClick={() => select(i)} aria-pressed={i === row}>
                <span>{labelOf(r)}</span>
                <i>
                  <i
                    style={{
                      left: ((Math.min(0, values[i]) - lo) / range) * 100 + "%",
                      width: (Math.abs(values[i]) / range) * 100 + "%",
                    }}
                    data-negative={values[i] < 0}
                  />
                </i>
                <b>{format(values[i], i)}</b>
              </button>
            ) : (
              <button className="viz-stop" key={i} onClick={() => select(i)} aria-pressed={i === row}>
                <time>{r[time]}</time>
                <span>{r.filter((_, k) => ![column, time, lat, data.lon, unit].includes(k)).join(" · ")}</span>
                <b>{column != null && format(values[i], i)}</b>
              </button>
            ),
          )
        )}
      </div>
      <footer>
        <div>
          {view === "Map" || rows.length <= count ? (
            (time >= 0 && lat >= 0 ? "Stop " : time >= 0 ? "Item " : "Row ") + (row + 1) + " of " + rows.length
          ) : (
            <>
              <button
                aria-label="Previous rows"
                disabled={!offset}
                onClick={() => {
                  select(offset - count);
                }}
              >
                <ChevronLeft />
              </button>
              {offset + 1}–{offset + visible.length} / {rows.length}
              <button
                aria-label="More rows"
                disabled={offset + count >= rows.length}
                onClick={() => {
                  select(offset + count);
                }}
              >
                <ChevronRight />
              </button>
            </>
          )}
        </div>
        <span title={quote}>{detail}</span>
        {add && (
          <button onClick={() => add(quote)}>
            Quote row <ArrowUpRight />
          </button>
        )}
      </footer>
    </section>
  );
}
