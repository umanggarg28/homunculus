import { parse } from "papaparse";
import { argumentPairs, type ToolStep } from "@/lib/toolSteps";
import { withoutLabel } from "@/lib/outside";
import { seriesFor } from "@/studio/series";

export const argsOf = (step: ToolStep) => Object.fromEntries(argumentPairs(step.arguments));
export function content(step: ToolStep) {
  if (step.name === "read") return step.result.replace(/^\d+\t/gm, "");
  if (step.name === "write") return argsOf(step).content ?? "";
  return withoutLabel(step.result);
}
export type Grid = {
  head: string[];
  rows: string[][];
  origin: string;
  metrics: number[];
  lat: number;
  lon: number;
  time: number;
  agent: number;
  label: number;
};
const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
function grid(lines: string[][], origin: string): Grid | undefined {
  const [head, ...rows] = lines;
  if (
    !head ||
    head.length < 2 ||
    head.length > 60 ||
    !rows.length ||
    rows.length > 2000 ||
    head.some((s) => !s.trim() || s.length > 120) ||
    new Set(head).size !== head.length ||
    rows.some((r) => r.length !== head.length)
  )
    return;
  const col = (re: RegExp) => head.findIndex((s) => re.test(s.trim()));
  const lat = col(/^(lat|latitude)$/i),
    lon = col(/^(lon|lng|longitude)$/i);
  const time = col(/^(day|date|time|start|start[_ ]time|departure|when)$/i);
  const agent = col(/^(agent|worker|assignee|agent[_ ]id)$/i);
  const label = col(/^(name|location|place|stop|city|destination|task|event|activity|item|label|title)$/i);
  const numeric = head.flatMap((_, i) => (rows.every((r) => number.test(r[i].trim()) && Number.isFinite(+r[i])) ? [i] : []));
  const coords =
    numeric.includes(lat) && numeric.includes(lon) && rows.every((r) => Math.abs(+r[lat]) <= 90 && Math.abs(+r[lon]) <= 180);
  const metrics = numeric.filter(
    (i) => i !== time && i !== agent && i !== label && i !== lat && i !== lon && !(i === 0 && label < 0),
  );
  return {
    head,
    rows,
    origin,
    metrics,
    lat: coords ? lat : -1,
    lon: coords ? lon : -1,
    time,
    agent,
    label: label < 0 ? 0 : label,
  };
}
export function parseGrid(raw: string, origin: string): Grid | undefined {
  if (!raw || raw.length > 350000) return;
  const text = raw.trim().replace(/^```(?:json|csv|tsv|markdown)?\s*\n([\s\S]+)\n```$/i, "$1");
  if (/^[\[{]/.test(text)) {
    try {
      const obj = JSON.parse(text);
      const rows = Array.isArray(obj) ? obj : (obj.rows ?? obj.data ?? obj.itinerary ?? obj.agents ?? obj.results);
      if (
        !Array.isArray(rows) ||
        !rows.length ||
        rows.length > 2000 ||
        !rows.every(
          (r) =>
            r &&
            typeof r === "object" &&
            !Array.isArray(r) &&
            Object.values(r).every((v) => v == null || typeof v !== "object"),
        )
      )
        return;
      const keys = Object.keys(rows[0]);
      if (!rows.every((r) => Object.keys(r).length === keys.length && keys.every((k) => Object.hasOwn(r, k)))) return;
      return grid([keys, ...rows.map((r) => keys.map((k) => String(r[k] ?? "")))], origin);
    } catch {
      return;
    }
  }
  const lines = text.split(/\r?\n/);
  const parts = (s: string) =>
    s
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((v) => v.trim());
  const md = lines.findIndex((s, i) => i > 0 && s.includes("|") && parts(s).every((v) => /^:?-{2,}:?$/.test(v)));
  if (md > 0) {
    const body = [parts(lines[md - 1])];
    for (const line of lines.slice(md + 1)) {
      if (!line.includes("|")) break;
      body.push(parts(line));
    }
    return grid(body, origin);
  }
  if (!lines[0].includes(",") && !lines[0].includes("\t")) return;
  const csv = parse<string[]>(text, {
    delimiter: lines[0].includes("\t") ? "\t" : ",",
    skipEmptyLines: true,
    preview: 2002,
  });
  if (csv.errors.length || csv.meta.truncated) return;
  const result = grid(csv.data, origin);
  if (!result) return;
  if (/\.(csv|tsv)$/i.test(origin) || result.metrics.length || result.agent >= 0 || result.time >= 0 || result.lat >= 0)
    return result;
}
export function gridFor(step?: ToolStep) {
  if (!step || step.outcome !== "ok") return;
  const args = argsOf(step),
    source = content(step);
  if (/\.csv$/i.test(args.path) && seriesFor(source)) return;
  if (["edit", "rename", "delete", "list", "web_search", "web_fetch"].includes(step.name)) return;
  return parseGrid(source, args.path || step.name);
}

export type Source = { url: string; domain: string; title: string; queries: number[]; reads: number[]; failed: number[] };
export function sourcesFor(steps: ToolStep[]) {
  const sources = new Map<string, Source>();
  const queries = new Map<number, string>();
  function get(value: string) {
    try {
      const url = new URL(value);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
      url.hash = "";
      const key = url.href;
      if (!sources.has(key))
        sources.set(key, {
          url: key,
          domain: url.host.replace(/^www\./, ""),
          title: url.pathname,
          queries: [],
          reads: [],
          failed: [],
        });
      return sources.get(key);
    } catch {
      return;
    }
  }
  steps.forEach((s, i) => {
    if (!s.name.startsWith("web_")) return;
    const args = argsOf(s);
    if (s.name === "web_search" && s.outcome === "ok") {
      queries.set(i, args.query);
      const lines = content(s).split("\n");
      for (let k = 0; k < lines.length - 1; k++) {
        const hit = lines[k].match(/^\d+\. (.+)$/);
        if (!hit) continue;
        const source = get(lines[k + 1].trim());
        if (source) {
          source.title = hit[1];
          if (!source.queries.includes(i)) source.queries.push(i);
        }
      }
    } else if (s.name === "web_fetch" && s.outcome !== "waiting") {
      const source = get(args.url);
      if (source) (s.outcome === "ok" ? source.reads : source.failed).push(i);
    }
  });
  return { queries, sources: [...sources.values()] };
}

const code = /\.(?:tsx?|jsx?|py|rs|go|c|cc|cpp|h|rb|kt|swift|java|css|html|sh|sql|vue|svelte|toml|yaml|yml|dart|php)$/i;
export function outline(steps: ToolStep[]) {
  const project: number[] = [],
    agents = new Map<string, number[]>();
  let hasCode = false;
  steps.forEach((s, i) => {
    const args = argsOf(s);
    if (["read", "write", "edit", "rename", "delete", "shell", "list", "search"].includes(s.name)) {
      project.push(i);
      if (s.name === "shell" || code.test(args.path) || code.test(args.to)) hasCode = true;
    }
    // Only cards with an explicit worker identity may be grouped as agent activity.
    const id =
      args.agent_id ||
      args.worker_id ||
      (/^(delegate|spawn_agent|agent_task|handoff)$/.test(s.name) ? args.agent : undefined);
    if (id) {
      if (!agents.has(id)) agents.set(id, []);
      agents.get(id)!.push(i);
    }
  });
  return { project, agents, hasCode };
}

// A place and value must occur together, and resolve to a single row.
// Short labels or a repeated value on its own are not evidence.
export function mentionedRecord(data: Grid, reply: string) {
  const statements = reply.split(/(?:[.!?]\s+|\n)/);
  const seen = new Map<string, number[]>();
  data.rows.forEach((r, i) => {
    const label = r[data.label].trim();
    if (label.length < 3 || label.length > 100 || number.test(label)) return;
    if (!seen.has(label)) seen.set(label, []);
    seen.get(label)!.push(i);
  });
  const matches: { row: number; text: string }[] = [];
  for (const [label, indices] of seen) {
    if (indices.length !== 1 || !reply.includes(label)) continue;
    const index = indices[0];
    const hit = statements.some((s) => {
      const pos = s.indexOf(label);
      if (pos < 0 || /[\p{L}\p{N}]/u.test(s[pos - 1] || "") || /[\p{L}\p{N}]/u.test(s[pos + label.length] || ""))
        return false;
      const values = s
        .replace(/(\d),(?=\d{3}\b)/g, "$1")
        .match(/[-+]?\d+(?:\.\d+)?/g)
        ?.map(Number);
      return data.metrics.some((col) => values?.includes(+data.rows[index][col]));
    });
    if (hit) matches.push({ row: index, text: label });
  }
  return matches.length === 1 ? matches[0] : undefined;
}

export function rowText(data: Grid, row: number) {
  return data.head.map((name, i) => name + " " + data.rows[row][i]).join(", ");
}

export const exampleTable =
  "Day,City,Activity,Latitude,Longitude,Cost,Currency\nMon,Bengaluru,Check in,12.97,77.59,1600,INR\nTue,Mysuru,Palace,12.30,76.64,800,INR\nWed,Kochi,Ferry,9.93,76.26,2100,INR\nThu,Madurai,Museum,9.93,78.12,1400,INR\nFri,Chennai,Flight,13.08,80.27,2300,INR";

// A question followed by a fenced table is a single message. Keep both parts in
// the shared draft so the user can inspect exactly what will be sent.
export const withTable = (question: string, table: string) => question + "\n\n```csv\n" + table + "\n```";
export function splitTable(message: string) {
  const marker = "\n\n```csv\n";
  const split = message.lastIndexOf(marker);
  return split >= 0 && message.endsWith("\n```")
    ? { question: message.slice(0, split), table: message.slice(split + marker.length, -4) }
    : { question: "", table: message };
}
export const exampleRequest = withTable("Which stop costs the most, and how much is it?", exampleTable);
