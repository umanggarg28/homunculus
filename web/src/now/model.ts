import type { ChatMessage } from "@/hooks/useChatStream";
import type { Approval, Job } from "@/lib/api";
import { argumentPairs, type ToolStep } from "@/lib/toolSteps";
import { stepSubject, stepWords } from "@/thread/steps";

/** One model call's usage, as the server's `usage` event sends it. */
export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cached_input_tokens: number;
  /** What the provider says the call cost, when it says. */
  cost_usd: number | null;
}

export type ChipIcon = "folder" | "file" | "pen" | "search" | "web" | "terminal" | "clock" | "tool";
export type ChipState = "live" | "done" | "ask" | "failed" | "allowed";

/** One step of a turn, as its chip shows it. */
export interface Chip {
  n: number;
  label: string;
  icon: ChipIcon;
  state: ChipState;
  /** The file the step worked on, which the chip opens. */
  file: string | null;
}

const ICONS: Record<string, ChipIcon> = {
  list: "folder",
  read: "file",
  write: "pen",
  edit: "pen",
  delete: "pen",
  rename: "pen",
  search: "search",
  web_search: "web",
  web_fetch: "web",
  shell: "terminal",
  wake_at: "clock",
  cancel_wake: "clock",
};
const FILE_TOOLS = new Set(["read", "write", "edit", "delete", "rename"]);

export const pathOf = (step: ToolStep) =>
  FILE_TOOLS.has(step.name) ? (Object.fromEntries(argumentPairs(step.arguments)).path ?? null) : null;

/** The turn's steps as chips. While the turn runs, its last step is the live one. */
export function chipsFor(steps: ShownStep[], running: boolean): Chip[] {
  return steps.map((step, i) => {
    const subject = stepSubject(step.arguments) ?? step.name;
    if (step.decided)
      return {
        n: i + 1,
        label:
          step.outcome !== "waiting"
            ? stepWords(step).title
            : `${subject}, ${step.decided === "allowed" ? "you allowed it" : "you said no"}`,
        icon: ICONS[step.name] ?? "tool",
        state: step.outcome === "failed" ? "failed" : step.decided === "allowed" ? "allowed" : "done",
        file: pathOf(step),
      };
    const waiting = step.outcome === "waiting";
    const state: ChipState = waiting
      ? "ask"
      : step.outcome === "failed"
        ? "failed"
        : running && i === steps.length - 1
          ? "live"
          : "done";
    const label = waiting
      ? `${subject}, waiting for you`
      : stepWords(step).title;
    return { n: i + 1, label, icon: ICONS[step.name] ?? "tool", state, file: pathOf(step) };
  });
}

/** One file the turn touched. */
export interface TouchedFile {
  path: string;
  action: string;
  step: number;
  /** Its first line with words in it, as the file list shows under the name. */
  preview: string;
}

const VERBS: Record<string, string> = {
  read: "Read",
  write: "Written",
  edit: "Edited",
  delete: "Deleted",
  rename: "Renamed",
};

/** Each file the turn worked on, once, with the step that first touched it. */
export function filesFor(steps: ToolStep[]): TouchedFile[] {
  const seen = new Map<string, TouchedFile>();
  steps.forEach((step, i) => {
    const path = pathOf(step);
    if (!path || step.outcome !== "ok" || seen.has(path)) return;
    const text =
      step.name === "read"
        ? readLines(step.result).map((l) => l.text)
        : (Object.fromEntries(argumentPairs(step.arguments)).content ?? "").split("\n");
    const preview = text.find((line) => line.trim())?.trim() ?? "";
    seen.set(path, { path, action: `${VERBS[step.name]} at step ${i + 1}`, step: i + 1, preview });
  });
  return [...seen.values()];
}

export interface Line {
  n: number;
  text: string;
}

const NUMBERED = /^(\d+)\t(.*)$/;

/** The numbered lines a read returns. Anything else, such as an error, gives none. */
export function readLines(result: string): Line[] {
  const lines = result.split("\n");
  if (!lines.every((line) => NUMBERED.test(line))) return [];
  return lines.map((line) => {
    const [, n, text] = line.match(NUMBERED)!;
    return { n: Number(n), text };
  });
}

export interface Meter {
  input: number;
  output: number;
  cached: number;
  /** Null when no call reported a cost, so nothing is claimed that is not known. */
  cost: number | null;
}

/** The turn's usage, summed over its model calls. */
export function meterFor(usages: Usage[]): Meter {
  const costs = usages.map((u) => u.cost_usd).filter((c): c is number => c !== null && c !== undefined);
  return {
    input: usages.reduce((sum, u) => sum + u.input_tokens, 0),
    output: usages.reduce((sum, u) => sum + u.output_tokens, 0),
    cached: usages.reduce((sum, u) => sum + u.cached_input_tokens, 0),
    cost: costs.length ? costs.reduce((sum, c) => sum + c, 0) : null,
  };
}

/** The turn's title, or "New run" until one arrives. */
export const titleOf = (title: string | null | undefined) => title?.trim() || "New run";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The conversation's row for a finished turn: how long it worked and what it did. */
export function workedFor(steps: ToolStep[], ms: number): string {
  const took = ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`;
  const read = new Set(steps.filter((s) => s.name === "read" && s.outcome === "ok").map(pathOf)).size;
  const wrote = new Set(
    steps.filter((s) => ["write", "edit"].includes(s.name) && s.outcome === "ok").map(pathOf),
  ).size;
  const asked = steps.filter((s) => s.outcome === "waiting").length;
  const counted = new Set(["read", "write", "edit", "list"]);
  const other = steps.filter((s) => !counted.has(s.name) && s.outcome !== "waiting").length;
  const parts = [
    read && `read ${count(read, "file", "files")}`,
    wrote && `wrote ${count(wrote, "file", "files")}`,
    asked && (asked === 1 ? "asked you once" : `asked you ${asked} times`),
    other && count(other, "other action", "other actions"),
  ].filter(Boolean);
  // Beside other work a listing adds nothing to say; alone, it was the work.
  if (!parts.length && steps.some((s) => s.name === "list" && s.outcome === "ok")) parts.push("looked through the files");
  return [`Worked for ${took}`, ...parts].join(", ");
}

/** A step as the work area shows it. A past step that asked the operator says how they
 *  answered; once the action it asked for has run, it is shown as that action. */
export type ShownStep = ToolStep & { decided?: "allowed" | "denied" };

const DECIDED: Partial<Record<Approval["status"], ShownStep["decided"]>> = {
  approved: "allowed",
  done: "allowed",
  denied: "denied",
};

/** A past job's steps in the shape the live stream reports, so one work area shows both.
 *  The activity log does not keep each step's duration. An approved action joins the job
 *  that asked as a step of its own, with the same request id; it is shown in the place
 *  of the request, so one action is one step. */
export function stepsOf(job: Job, approvals: Approval[] = []): ShownStep[] {
  const status = new Map(approvals.map((a) => [a.id, a.status]));
  const allowed = (request: string | null) => !!request && DECIDED[status.get(request) ?? "pending"] === "allowed";
  const asked = new Set(job.steps.filter((s) => s.outcome === "waiting" && allowed(s.request)).map((s) => s.request));
  const ran = new Map(job.steps.filter((s) => s.outcome !== "waiting" && s.request).map((s) => [s.request, s]));
  return job.steps.flatMap((s) => {
    if (s.outcome !== "waiting" && asked.has(s.request)) return [];
    const decided = s.outcome === "waiting" && s.request ? DECIDED[status.get(s.request) ?? "pending"] : undefined;
    const shown = (decided === "allowed" && ran.get(s.request)) || s;
    return [
      {
        name: shown.name,
        arguments: shown.arguments,
        answer: shown.answer,
        result: shown.result,
        outcome: shown.outcome,
        durationMs: 0,
        ...(decided && { decided }),
      },
    ];
  });
}

// Arguments as one canonical text, since the stream and the approval may space them apart.
function canonical(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args));
  } catch {
    return args;
  }
}

/** Live steps that asked, marked with the operator's answer once there is one. The live
 *  stream does not carry the request's id, so a request is matched by tool and arguments. */
export function decided(steps: ShownStep[], approvals: Approval[]): ShownStep[] {
  return steps.map((step) => {
    if (step.outcome !== "waiting" || step.decided) return step;
    const answer = approvals.find(
      (a) => a.tool === step.name && canonical(a.arguments) === canonical(step.arguments) && a.status !== "pending",
    );
    const verdict = answer ? DECIDED[answer.status] : undefined;
    return verdict ? { ...step, decided: verdict } : step;
  });
}

/** Which job each reply in the conversation came from, by the reply's index. The
 *  conversation and the activity log are kept apart on the server, so they are matched
 *  here by request text, in order, each job used once. Work the agent started on its
 *  own has no request in the conversation. */
export function turnsFor(messages: ChatMessage[], jobs: Job[]): Map<number, Job> {
  const queue = jobs.filter((j) => !j.unprompted && !j.notice).reverse();
  const turns = new Map<number, Job>();
  let from = 0;
  let open: Job | null = null;
  messages.forEach((m, i) => {
    if (m.role === "user") {
      const at = queue.findIndex((j, k) => k >= from && j.message === m.content);
      open = at === -1 ? null : queue[at];
      if (at !== -1) from = at + 1;
    } else if (open && !m.inFlight) {
      turns.set(i, open);
      open = null;
    }
  });
  return turns;
}

/** Dollars to a tenth of a cent. One model call often costs less than that, and three
 *  places would show it as free, so a smaller cost keeps up to two significant figures. */
export function money(cost: number): string {
  if (cost === 0 || cost >= 0.001) return cost.toFixed(3);
  return cost.toFixed(1 - Math.floor(Math.log10(cost))).replace(/0+$/, "");
}

const NUMBER_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** What the agent says when a job is done: how many actions it took, in words while the
 *  number is small, and what they cost. */
export function doneLine(actions: number, cost: number | null): string {
  const price = cost === null ? "" : `$${money(cost)}`;
  if (!actions) return price ? `Done, ${price}.` : "Done.";
  const n = NUMBER_WORDS[actions] ?? String(actions);
  return `Done. ${n} ${actions === 1 ? "action" : "actions"}${price && `, ${price}`}.`;
}

/** An answered request, as the conversation shows it once the operator has decided. */
export interface Receipt {
  text: string;
  /** It ran, or the operator did it; false when the operator said no. */
  ok: boolean;
  at: string | null;
}

/** The receipt for a notice the program wrote after an approval was answered. The
 *  server names the request as "request <id>," in every such notice. */
export function receiptOf(notice: string, approvals: Approval[]): Receipt | null {
  const id = /request ([\w-]+),/.exec(notice)?.[1];
  const a = approvals.find((x) => x.id === id);
  if (!a) return null;
  const what = [a.tool, stepSubject(a.arguments)].filter(Boolean).join(" ");
  if (a.status === "approved") {
    const ran: ToolStep = { name: a.tool, arguments: a.arguments, answer: "act", result: "", durationMs: 0, outcome: "ok" };
    return { text: stepWords(ran).title, ok: true, at: a.decided };
  }
  if (a.status === "done") return { text: `Done by you: ${what}`, ok: true, at: a.decided };
  if (a.status === "denied") return { text: `You did not allow: ${what}`, ok: false, at: a.decided };
  return null;
}
