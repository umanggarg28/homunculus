import { gridFor } from "@/visuals/model";
import { useRef, useEffect, useState } from "react";
import { X, Columns2 } from "lucide-react";
import type { ToolStep } from "@/lib/toolSteps";
import { WorkSurface } from "@/studio/WorkSurface";
import { outcomeLabel, chartOf, quoteProps, withLine, subject, type Matches } from "./Evidence";

export function Compare({
  steps,
  at,
  other,
  initialRow,
  matches,
  add,
  close,
}: {
  steps: ToolStep[];
  at: number;
  other: number;
  initialRow: number;
  matches: Matches;
  add: (s: string, n: number) => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [pair, set] = useState([at, other]);
  const [quotes, pick] = useState<Record<number, string>>({});
  const [rows, select] = useState<Record<number, number>>({ [at]: initialRow });
  const chosen = pair.map((i) => quotes[i]).filter(Boolean);
  useEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  return (
    <dialog ref={ref} className="lb-compare" aria-label="Compare actions" onCancel={close}>
      <header className="lb-row">
        <h2>
          <Columns2 /> Compare actions
        </h2>
        <button
          className="lb-add-pair"
          disabled={!chosen.length}
          onClick={() => {
            close();
            add(chosen.join("\n"), chosen.length);
          }}
        >
          {chosen.length ? "Add " + chosen.length + " to draft" : "Add to draft"}
        </button>
        <button aria-label="Close comparison" onClick={close}>
          <X />
        </button>
      </header>
      <div className="lb-panes">
        {pair.map((index, side) => {
          const s = steps[index];
          if (!s) return null;
          const match = matches.find((m) => m.index === index);
          const chart = chartOf(s);
          const row = rows[index] ?? match?.row ?? (chart?.values.length || 1) - 1;
          const props = gridFor(s) ? { quoteLabel: "Quote row" } : quoteProps(chart, row, match);
          return (
            <section key={side}>
              <select
                aria-label={side ? "Right action" : "Left action"}
                value={index}
                onChange={(e) => set(pair.map((i, k) => (side === k ? Number(e.target.value) : i)))}
              >
                {steps.map((step, i) => (
                  <option key={i} disabled={i === pair[1 - side]} value={i}>
                    Action {i + 1} · {step.name} {subject(step)}
                  </option>
                ))}
              </select>
              <WorkSurface
                key={index}
                title={subject(s)}
                step={s}
                outcome={outcomeLabel(s)}
                {...props}
                row={row}
                setRow={(n) => {
                  select({ ...rows, [index]: n });
                  pick({ ...quotes, [index]: "" });
                }}
                selectedQuote={quotes[index]}
                clearQuote={() => pick({ ...quotes, [index]: "" })}
                quoteLabel={props.quoteLabel || "Select file"}
                add={(text) => {
                  const ref = withLine(text, s, match);
                  pick({ ...quotes, [index]: ref });
                }}
              />
              {quotes[index] && (
                <div className="lb-selected-quote">
                  <span title={quotes[index]}>{quotes[index]}</span>
                  <button
                    aria-label={"Remove selection from " + (side ? "right" : "left") + " action"}
                    onClick={() => pick({ ...quotes, [index]: "" })}
                  >
                    <X />
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </dialog>
  );
}
