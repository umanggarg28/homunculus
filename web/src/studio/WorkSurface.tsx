import { gridFor, rowText } from "@/visuals/model";
import { GridView } from "@/visuals/GridView";
import { seriesFor } from "./series";
import { useState } from "react";
import { argumentPairs, type ToolStep } from "@/lib/toolSteps";
import { withoutLabel } from "@/lib/outside";

type Include = (text: string) => void;
interface Props {
  step: ToolStep;
  title: string;
  outcome: string;
  add?: Include;
  highlight?: string;
  selectedQuote?: string;
  clearQuote?: () => void;
  quoteLabel?: string;
  quoteText?: string;
  tabular?: boolean;
  row?: number;
  setRow?: (index: number) => void;
}

function Chart({
  data,
  include,
  row,
  setRow,
}: Pick<Props, "row" | "setRow"> & { data: NonNullable<ReturnType<typeof seriesFor>>; include?: Include }) {
  const { head, values } = data;
  const [local, setLocal] = useState(values.length - 1);
  const cursor = row ?? local;
  const setCursor = setRow ?? setLocal;
  const max = Math.max(...values.map((row) => Number(row[1]))) || 1;
  const [x, y] = values[cursor] ?? values[values.length - 1];
  const delta = cursor && values[cursor - 1] ? Number(y) - Number(values[cursor - 1][1]) : null;
  return (
    <div className="plot">
      <div className="plot-title">
        {head[1]}
        <strong>{y}</strong>
        {delta != null && (
          <output title={"Change from " + head[0] + " " + values[cursor - 1][0]}>
            {delta < 0 ? "−" : delta > 0 ? "+" : ""}
            {Number(Math.abs(delta).toPrecision(12))}
          </output>
        )}
        <span>
          {head[0]} {x}
        </span>
      </div>
      <div className="bars">
        {values.map(([label, value], i) => (
          <button
            key={i}
            type="button"
            aria-label={head[0] + " " + label + ", " + value + " " + head[1] + (include ? ", add to draft" : "")}
            title={include ? "Add this data point to your draft" : label + " · " + value}
            data-decrease={i > 0 && Number(value) < Number(values[i - 1][1])}
            aria-pressed={cursor === i}
            onFocus={() => !setRow && setCursor(i)}
            onPointerEnter={() => !setRow && setCursor(i)}
            onClick={() => {
              setCursor(i);
              include?.(head[0] + " " + label + ", " + head[1] + " " + value);
            }}
          >
            <i style={{ height: 100 * (Number(value) / max) + "%" }} />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const task = /^\s*[-*+] \[([ xX])\]\s+(.+)$/;

function Page({ source, include, highlight }: { source: string; include?: Include; highlight?: string }) {
  const lines = source.split("\n");
  const tasks = lines.filter((line) => task.test(line));
  const done = tasks.filter((line) => line.match(task)?.[1] !== " ").length;
  return (
    <div className="notepage">
      {tasks.length > 0 && (
        <div className="tally" aria-label={done + " of " + tasks.length + " complete"}>
          <svg viewBox="0 0 44 44" aria-hidden="true">
            <circle cx="22" cy="22" r="18" stroke="var(--dim)" />
            <circle
              cx="22"
              cy="22"
              r="18"
              stroke="var(--signal)"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={(100 * done) / tasks.length + " 100"}
            />
          </svg>
          {done}/{tasks.length}
        </div>
      )}
      {lines.map((line, i) => {
        const item = line.match(task);
        if (item)
          return (
            <button
              type="button"
              key={i}
              className="note-task"
              disabled={!include}
              data-done={item[1] !== " "}
              aria-label={include ? "Quote task " + item[2] : undefined}
              title={include ? "Quote this task in your draft" : undefined}
              onClick={() => include?.(item[2])}
            >
              <i aria-hidden="true">{item[1] !== " " ? "✓" : ""}</i>
              <span>{item[2]}</span>
              {include && <b aria-hidden="true">Quote</b>}
            </button>
          );
        if (line.startsWith("# ")) return <h4 key={i}>{line.slice(2)}</h4>;
        if (/^#{2,6} /.test(line)) return <h5 key={i}>{line.replace(/^#+ /, "")}</h5>;
        return line && <p key={i}>{line === highlight ? <mark>{line}</mark> : line}</p>;
      })}
    </div>
  );
}

export function WorkSurface({
  step,
  title,
  outcome,
  add,
  highlight,
  tabular,
  row,
  setRow,
  quoteLabel,
  quoteText,
  selectedQuote,
  clearQuote,
}: Props) {
  const args = Object.fromEntries(argumentPairs(step.arguments));
  const [raw, setRaw] = useState(false);
  const [quote, setQuote] = useState("");
  const path = step.name === "rename" ? args.to : (args.path ?? args.url);
  const ok = step.outcome === "ok";
  const content = step.name === "read" ? step.result : withoutLabel(step.result);
  const source =
    step.name === "read"
      ? content.replace(/^\d+\t/gm, "")
      : step.name === "write" && ok
        ? (args.content ?? content)
        : content;
  // Preserve the fetched URL (including any redirect) and pagination. The
  // transport details and the original text remain available in Source.
  const article =
    ok &&
    step.name === "web_fetch" &&
    content.match(/^Read (https?:\/\/\S+) \(\d+ bytes, [^\n]+\)\.\n(?:(Characters [^\n]+)\n)?\n([\s\S]+)$/);
  const file = ok && (step.name === "read" || step.name === "write");
  const data = gridFor(step);
  const chart = file && /\.csv$/i.test(path) ? seriesFor(source) : undefined;
  const markdown = file && /\.md$/i.test(path) && !source.includes("```") && source.length <= 24000;
  const folder = ok && step.name === "list" && content && !/^\((empty|no skills)\)$/.test(content.trim());
  const include =
    add && path && ok && step.name !== "delete"
      ? (text: string) => add(JSON.stringify(path) + (text ? " — " + JSON.stringify(text) : ""))
      : undefined;
  const command = step.name === "shell";
  return (
    <article className="surface" data-terminal={command} data-outcome={step.outcome}>
      <header>
        <div>
          <small>
            {outcome}
            {!raw && (data || chart) && tabular ? " · " + (data?.rows.length ?? chart?.values.length) + " rows" : ""}
          </small>
          <h3 title={title}>{title}</h3>
        </div>
        {(data || chart || markdown || folder || article) && (
          <button
            className="text-action"
            onClick={() => {
              setRaw(!raw);
              setQuote("");
            }}
          >
            {raw ? "Preview" : "Source"}
          </button>
        )}
        {include && (
          <button
            className="text-action quote"
            title={selectedQuote && !quote ? "Remove " + selectedQuote : path}
            onClick={() => {
              if (selectedQuote && !quote) {
                clearQuote?.();
                return;
              }
              include(quote || (data && row != null ? rowText(data, row) : quoteText) || "");
              setQuote("");
            }}
          >
            {quote
              ? "Quote selection"
              : selectedQuote
                ? "Selected ✓"
                : quoteLabel || (data && row != null ? "Quote row" : "+ Add to draft")}
          </button>
        )}
      </header>
      <div
        className="sheet-body"
        key={String(raw)}
        onMouseUp={(e) => {
          const sel = window.getSelection();
          setQuote(
            sel && e.currentTarget.contains(sel.anchorNode) && e.currentTarget.contains(sel.focusNode)
              ? sel.toString().trim()
              : "",
          );
        }}
      >
        {step.outcome === "waiting" ? (
          <pre>{step.arguments}</pre>
        ) : !raw && data ? (
          tabular && data.rows.length <= 150 ? (
            <table className="lb-data viz-table">
              <thead>
                <tr>
                  {data.head.map((key) => (
                    <th key={key}>{key}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((cells, i) => (
                  <tr key={i} data-selected={i === row} onClick={() => setRow?.(i)}>
                    {cells.map((cell, k) => (
                      <td key={k}>{k === data.label ? <button onClick={() => setRow?.(i)}>{cell}</button> : cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <GridView data={data} current={row} change={setRow} add={include && !setRow ? add : undefined} />
          )
        ) : !raw && chart ? (
          tabular ? (
            <table className="lb-data">
              <thead>
                <tr>
                  <th>{chart.head[0]}</th>
                  <th>{chart.head[1]}</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {chart.values.map(([x, y], index) => {
                  const change = index === 0 ? null : Number((+y - Number(chart.values[index - 1][1])).toPrecision(10));
                  return (
                    <tr
                      key={index}
                      data-selected={index === row}

                      onClick={() => setRow?.(index)}
                    >
                      <td>
                        <button onClick={() => setRow?.(index)} title="Select row">
                          {x}
                        </button>
                      </td>
                      <td>{y}</td>
                      <td data-drop={change !== null && change < 0}>
                        {change === null ? "—" : change > 0 ? "+" + change : change}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Chart data={chart} include={setRow ? undefined : include} row={row} setRow={setRow} />
          )
        ) : !raw && article ? (
          <div className="web-excerpt">
            {article[1] !== path && <small>Fetched from {article[1]}</small>}
            {article[2] && <small>{article[2]}</small>}
            {highlight && article[3].includes(highlight) ? (
              <>
                {article[3].slice(0, article[3].indexOf(highlight))}
                <mark>{highlight}</mark>
                {article[3].slice(article[3].indexOf(highlight) + highlight.length)}
              </>
            ) : (
              article[3]
            )}
          </div>
        ) : !raw && markdown ? (
          <Page source={source} include={include} highlight={highlight} />
        ) : !raw && folder ? (
          <div className="directory">
            {content
              .trimEnd()
              .split("\n")
              .map((name, i) => {
                const child = (path && path !== "." ? path.replace(/\/$/, "") + "/" : "") + name;
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={!add}
                    onClick={() => add?.(JSON.stringify(child))}
                    title={add ? "Add path to draft" : undefined}
                  >
                    <i aria-hidden="true">{name.endsWith("/") ? "▤" : "▧"}</i>
                    {name}
                    {add && <b>+</b>}
                  </button>
                );
              })}
          </div>
        ) : ok && step.name === "edit" && args.old != null && args.new != null ? (
          <pre className="change">
            <del>− {args.old}</del>
            <ins>+ {args.new}</ins>
          </pre>
        ) : (
          <pre>
            {command && (
              <strong>
                $ {args.command}
                {"\n"}
              </strong>
            )}
            {highlight && source.includes(highlight) ? (
              <>
                {source.slice(0, source.indexOf(highlight))}
                <mark>{highlight}</mark>
                {source.slice(source.indexOf(highlight) + highlight.length)}
              </>
            ) : (
              source || (file ? "Empty file" : step.name)
            )}
          </pre>
        )}
      </div>
    </article>
  );
}
