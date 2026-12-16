import { useState } from "react";

const prompts = [
  ["Explore", "Map my workspace and point out any unfinished work."],
  ["Recall", "Look in memory for relevant goals and deadlines."],
  ["Prioritize", "Pick the three most important next steps and explain why."],
  ["Investigate", "Check my notes for contradictions and cite both sources."],
  ["Compare", "Find related drafts in my workspace and compare them."],
  ["Outline", "Turn the findings into a short outline."],
];
export function Prompts({ draft, running, add }: { draft: string; running: boolean; add: (text: string) => void }) {
  const [offset, change] = useState(0);
  return (
    <div className="prompt-view">
      {running ? (
        <p className="listening">Waiting for the first tool result…</p>
      ) : (
        <div className="suggest">
          <div className="suggest-head">
            <h3>Shape your request</h3>
            <button type="button" className="text-action" onClick={() => change(offset ? 0 : 3)}>
              More ideas ↻
            </button>
          </div>
          <div className="fan">
            {prompts.slice(offset, offset + 3).map(([title, text]) => (
              <button type="button" key={title} disabled={draft.includes(text)} onClick={() => add(text)}>
                <b>{draft.includes(text) ? "✓" : "+"}</b>
                <strong>{title}</strong>
                <span>{text}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
