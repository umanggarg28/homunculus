import { describe, expect, it } from "vitest";
import type { ToolStep } from "@/lib/toolSteps";
import type { ChatMessage } from "@/hooks/useChatStream";
import type { Job } from "@/lib/api";
import { chipsFor, decided, doneLine, filesFor, meterFor, money, readLines, receiptOf, stepsOf, titleOf, turnsFor, workedFor } from "./model";

const step = (name: string, args: Record<string, string>, extra: Partial<ToolStep> = {}): ToolStep => ({
  name,
  answer: "act",
  arguments: JSON.stringify(args),
  result: "",
  durationMs: 40,
  outcome: "ok",
  ...extra,
});

const listed = step("list", { path: "." }, { result: "launch.md\nreaders.csv" });
const readLaunch = step("read", { path: "launch.md" }, { result: "1\t# Field Notes\n2\t\n3\tPublish on Saturday." });
const readReaders = step("read", { path: "readers.csv" }, { result: "1\tWeek,Readers\n2\tWeek 08,131" });
const asked = step("shell", { command: "git push" }, { answer: "ask", outcome: "waiting", result: "Waiting for approval." });

describe("chipsFor", () => {
  it("numbers each step, names it in words and marks the one running now", () => {
    const chips = chipsFor([listed, readLaunch], true);

    expect(chips.map((c) => [c.n, c.label, c.state, c.file])).toEqual([
      [1, "Looked through the files", "done", null],
      [2, "Read launch.md", "live", "launch.md"],
    ]);
  });

  it("marks a step that waits for the operator, and a failed one", () => {
    const failed = step("read", { path: "missing.md" }, { outcome: "failed", result: "No such file." });

    const chips = chipsFor([failed, asked], false);

    expect(chips.map((c) => c.state)).toEqual(["failed", "ask"]);
    expect(chips[1].label).toBe("git push, waiting for you");
  });

  it("gives each kind of tool its icon", () => {
    const icons = chipsFor(
      [listed, readLaunch, step("write", { path: "a.md", content: "x" }), step("web_search", { query: "q" }), asked],
      false,
    ).map((c) => c.icon);

    expect(icons).toEqual(["folder", "file", "pen", "web", "terminal"]);
  });
});

describe("filesFor", () => {
  it("lists each file once, with the step that first touched it", () => {
    const again = step("read", { path: "launch.md" }, { result: "1\t# Field Notes" });

    const files = filesFor([listed, readLaunch, readReaders, again]);

    expect(files.map((f) => [f.path, f.action, f.preview])).toEqual([
      ["launch.md", "Read at step 2", "# Field Notes"],
      ["readers.csv", "Read at step 3", "Week,Readers"],
    ]);
  });

  it("leaves out a file the tool could not open", () => {
    const failed = step("read", { path: "missing.md" }, { outcome: "failed", result: "No such file." });

    expect(filesFor([failed])).toEqual([]);
  });
});

describe("readLines", () => {
  it("reads the numbered lines a read returns, keeping blank ones", () => {
    expect(readLines(readLaunch.result)).toEqual([
      { n: 1, text: "# Field Notes" },
      { n: 2, text: "" },
      { n: 3, text: "Publish on Saturday." },
    ]);
  });

  it("gives nothing for a result that is not numbered lines", () => {
    expect(readLines("No such file.")).toEqual([]);
  });
});

describe("meterFor", () => {
  it("sums tokens and the cost the provider reported over the turn's model calls", () => {
    const meter = meterFor([
      { input_tokens: 1200, output_tokens: 80, cached_input_tokens: 1000, cost_usd: 0.0004 },
      { input_tokens: 1500, output_tokens: 120, cached_input_tokens: 1100, cost_usd: 0.0007 },
    ]);

    expect(meter.input).toBe(2700);
    expect(meter.output).toBe(200);
    expect(meter.cached).toBe(2100);
    expect(meter.cost).toBeCloseTo(0.0011);
  });

  it("has no cost when no call reported one", () => {
    expect(meterFor([{ input_tokens: 10, output_tokens: 2, cached_input_tokens: 0, cost_usd: null }]).cost).toBeNull();
    expect(meterFor([]).cost).toBeNull();
  });
});

describe("titleOf", () => {
  it("falls back to New run until a title arrives", () => {
    expect(titleOf(null)).toBe("New run");
    expect(titleOf("  ")).toBe("New run");
    expect(titleOf("Saturday launch check")).toBe("Saturday launch check");
  });
});

describe("workedFor", () => {
  it("says how long the turn took and what it did", () => {
    expect(workedFor([listed, readLaunch, readReaders, asked], 18_400)).toBe(
      "Worked for 18 s, read 2 files, asked you once",
    );
  });

  it("counts minutes past a minute, and other actions together", () => {
    const fetched = step("web_fetch", { url: "https://example.com" });
    expect(workedFor([fetched, fetched, step("write", { path: "a.md" })], 125_000)).toBe(
      "Worked for 2 min, wrote 1 file, 2 other actions",
    );
  });

  it("names a listing when it was the only work", () => {
    expect(workedFor([listed], 5_000)).toBe("Worked for 5 s, looked through the files");
  });
});

describe("money", () => {
  it("shows dollars to a tenth of a cent, and a smaller cost to two figures rather than as nothing", () => {
    expect(money(0.0021)).toBe("0.002");
    expect(money(0)).toBe("0.000");
    expect(money(0.00023)).toBe("0.00023");
    expect(money(0.00008651)).toBe("0.000087");
  });
});

const job = (id: string, message: string, extra: Partial<Job> = {}): Job => ({
  job: id,
  started: "2026-12-17T09:00:00Z",
  ended: "2026-12-17T09:00:18Z",
  span: null,
  message,
  notice: false,
  steps: [],
  reply: "Done.",
  error: null,
  feedback: null,
  ...extra,
});
const said = (role: ChatMessage["role"], content: string): ChatMessage => ({ id: role + content, role, content });

describe("stepsOf", () => {
  it("reads a past job's steps the way the live stream reports them", () => {
    const past = job("t1", "Check the launch", {
      steps: [{ time: "", name: "read", arguments: '{"path":"launch.md"}', answer: "act", result: "1\thi", outcome: "ok", request: null }],
    });

    expect(stepsOf(past)).toEqual([
      { name: "read", arguments: '{"path":"launch.md"}', answer: "act", result: "1\thi", outcome: "ok", durationMs: 0 },
    ]);
  });
});

describe("an answered request in a past turn", () => {
  const past = job("t1", "Tidy up", {
    steps: [
      { time: "", name: "delete", arguments: '{"path":"old.md"}', answer: "ask", result: "Waiting.", outcome: "waiting", request: "r1" },
      { time: "", name: "delete", arguments: '{"path":"old.md"}', answer: "act", result: "Deleted.", outcome: "ok", request: "r1" },
    ],
  });
  const approval = (status: "approved" | "denied" | "pending") =>
    ({ id: "r1", status }) as unknown as import("@/lib/api").Approval;

  it("shows an allowed request as the one action that ran", () => {
    const chips = chipsFor(stepsOf(past, [approval("approved")]), false);

    expect(chips.map((c) => [c.n, c.label, c.state])).toEqual([[1, "Deleted old.md", "allowed"]]);
  });

  it("shows an allowed action that then failed as failed", () => {
    const failed = { ...past, steps: [past.steps[0], { ...past.steps[1], outcome: "failed" as const, result: "No such file." }] };

    expect(chipsFor(stepsOf(failed, [approval("approved")]), false)[0].state).toBe("failed");
  });

  it("keeps the log as it is when it is read without the approvals", () => {
    expect(stepsOf(past)).toHaveLength(2);
  });

  it("says the operator allowed it until the action is in the log", () => {
    const answered = { ...past, steps: past.steps.slice(0, 1) };

    expect(chipsFor(stepsOf(answered, [approval("approved")]), false)[0].label).toBe("old.md, you allowed it");
  });

  it("says the operator said no", () => {
    expect(chipsFor(stepsOf(past, [approval("denied")]), false)[0].label).toBe("old.md, you said no");
  });

  it("still waits while the request is open", () => {
    expect(chipsFor(stepsOf(past, [approval("pending")]), false)[0].state).toBe("ask");
  });
});

describe("decided", () => {
  it("marks a live step that asked once its request is answered, matched by tool and arguments", () => {
    const asking = step("delete", { path: "old.md" }, { answer: "ask", outcome: "waiting" });
    const answered = { id: "r1", tool: "delete", arguments: JSON.stringify({ path: "old.md" }), status: "approved" };

    const steps = decided([listed, asking], [answered as unknown as import("@/lib/api").Approval]);

    expect(steps.map((s) => s.decided)).toEqual([undefined, "allowed"]);
  });

  it("leaves a step whose request is still open", () => {
    const asking = step("delete", { path: "old.md" }, { answer: "ask", outcome: "waiting" });
    const open = { id: "r1", tool: "delete", arguments: JSON.stringify({ path: "old.md" }), status: "pending" };

    expect(decided([asking], [open as unknown as import("@/lib/api").Approval])[0].decided).toBeUndefined();
  });
});

describe("doneLine", () => {
  it("says how many actions and what they cost, in words", () => {
    expect(doneLine(4, 0.0021)).toBe("Done. Four actions, $0.002.");
    expect(doneLine(1, null)).toBe("Done. One action.");
    expect(doneLine(0, 0.0004)).toBe("Done, $0.0004.");
    expect(doneLine(14, null)).toBe("Done. 14 actions.");
  });
});

describe("receiptOf", () => {
  const approval = (status: "approved" | "denied", extra = {}) =>
    ({ id: "r1", tool: "delete", arguments: '{"path":"old.md"}', kind: "ask", status, decided: "2026-12-17T09:01:02Z", ...extra }) as unknown as import("@/lib/api").Approval;

  it("names what ran once the operator allowed it", () => {
    expect(receiptOf("Approved: request r1, delete {\"path\": \"old.md\"}. It ran.", [approval("approved")])).toEqual({
      text: "Deleted old.md",
      ok: true,
      at: "2026-12-17T09:01:02Z",
    });
  });

  it("says what did not run when the operator said no", () => {
    expect(receiptOf("Declined: request r1, delete {}", [approval("denied")])?.text).toBe("You did not allow: delete old.md");
  });

  it("is nothing for a notice about no known request", () => {
    expect(receiptOf("Something else happened.", [approval("approved")])).toBeNull();
  });
});

describe("turnsFor", () => {
  it("pairs each reply with the job its request started, oldest first", () => {
    const messages = [said("user", "Check the launch"), said("assistant", "It is ready."), said("user", "Thanks"), said("assistant", "Any time.")];
    // The activity list comes newest first.
    const jobs = [job("t2", "Thanks"), job("t1", "Check the launch")];

    const turns = turnsFor(messages, jobs);

    expect([...turns.entries()].map(([i, j]) => [i, j.job])).toEqual([
      [1, "t1"],
      [3, "t2"],
    ]);
  });

  it("gives a repeated request the next job, not the first one again", () => {
    const messages = [said("user", "Again"), said("assistant", "One."), said("user", "Again"), said("assistant", "Two.")];
    const jobs = [job("t2", "Again"), job("t1", "Again")];

    expect([...turnsFor(messages, jobs).values()].map((j) => j.job)).toEqual(["t1", "t2"]);
  });

  it("skips work the agent started on its own and requests it has no job for", () => {
    const messages = [said("user", "Not recorded"), said("assistant", "Hi."), said("user", "Check"), said("assistant", "Done.")];
    const jobs = [job("t2", "Check"), job("w1", "Woke for a timer", { unprompted: true })];

    expect([...turnsFor(messages, jobs).entries()].map(([i, j]) => [i, j.job])).toEqual([[3, "t2"]]);
  });
});
