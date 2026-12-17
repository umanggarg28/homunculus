import { useEffect, useRef, useState } from "react";
import type { Job } from "@/lib/api";
import { filesFor, stepsOf, titleOf } from "./model";

/** One thing the Library can open: a run, or a file a run touched. */
interface Item {
  label: string;
  note: string;
  job: string;
  step: number | null;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

function itemsOf(jobs: Job[]): Item[] {
  const runs = jobs
    .filter((j) => !j.notice && !j.quiet)
    .map((j) => ({ label: titleOf(j.title ?? j.message), note: `Run, ${when(j.started)}`, job: j.job, step: null }));
  // Each file once, from the newest run that touched it.
  const seen = new Set<string>();
  const files = jobs.flatMap((j) =>
    filesFor(stepsOf(j))
      .filter((f) => !seen.has(f.path) && seen.add(f.path))
      .map((f) => ({ label: f.path, note: `${f.action}, ${when(j.started)}`, job: j.job, step: f.step })),
  );
  return [...runs, ...files];
}

/** Runs and the files they touched, searched by name. Command K or Control K opens it. */
export function Library({ jobs, open }: { jobs: Job[]; open: (job: string, step: number | null) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const show = () => {
    setQuery("");
    dialog.current?.showModal();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  const found = itemsOf(jobs).filter((i) => i.label.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <button type="button" className="tbtn lib-open" onClick={show} aria-keyshortcuts="Meta+K Control+K">
        <span>Library</span>
        <kbd>⌘K</kbd>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </button>
      <dialog
        className="lib"
        ref={dialog}
        aria-label="Library"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <input
          aria-label="Search runs and files"
          placeholder="Search runs and files"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul>
          {found.length ? (
            found.map((item) => (
              <li key={`${item.job}-${item.label}`}>
                <button
                  type="button"
                  onClick={() => {
                    dialog.current?.close();
                    open(item.job, item.step);
                  }}
                >
                  <span>{item.label}</span>
                  <small>{item.note}</small>
                </button>
              </li>
            ))
          ) : (
            <li className="none">{jobs.length ? "No matches" : "Nothing yet. Runs and the files they touch show here."}</li>
          )}
        </ul>
      </dialog>
    </>
  );
}
