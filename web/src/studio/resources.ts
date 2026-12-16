import { argumentPairs, type ToolStep } from "@/lib/toolSteps";
import { withoutLabel } from "@/lib/outside";
import { stationFor, type Station } from "./Station";

export interface Resource {
  name: string;
  station: Station;
  visits: number[];
  entries: string[];
  deleted: boolean;
}
export interface Run {
  resources: Resource[];
  sequence: number[];
}

// Identity is the observed target, independent of the verb. Only successful
// moves transfer identity. Commands are opaque: never infer files from shell text.
export function projectRun(steps: ToolStep[], through: number): Run {
  const resources: Resource[] = [];
  const sequence: number[] = [];
  const lookup = new Map<string, number>();
  for (const [i, step] of steps.slice(0, through + 1).entries()) {
    const args = Object.fromEntries(argumentPairs(step.arguments));
    const station = stationFor(step);
    const path = args.path?.replace(/^(\.\/)+/, "").replace(/\/$/, "") || args.path;
    const name =
      step.name === "search"
        ? [args.text, path].join(" in ")
        : (path ?? args.command ?? args.url ?? args.query ?? step.name);
    const key = path && step.name !== "search" ? "path:" + path : step.name + ":" + name;
    let id = lookup.get(key);
    if (id === undefined) {
      id = resources.length;
      resources.push({
        name: name === "." ? "Workspace" : name,
        station,
        visits: [],
        entries: [],
        deleted: false,
      });
      lookup.set(key, id);
    }
    const resource = resources[id];
    sequence.push(id);
    resource.visits.push(i);
    if (step.outcome !== "ok") continue;
    if (step.name === "list") {
      const text = withoutLabel(step.result).trim();
      resource.entries = ["(empty)", "(no skills)"].includes(text) || !text ? [] : text.split("\n");
    }
    if (step.name === "delete") {
      resource.deleted = true;
      lookup.delete(key);
    }
    if (step.name === "rename" && args.to) {
      resource.name = args.to;
      resource.station = stationFor({ name: "read", arguments: JSON.stringify({ path: args.to }) });
      lookup.delete(key);
      lookup.set("path:" + args.to, id);
    }
  }
  return { resources, sequence };
}
