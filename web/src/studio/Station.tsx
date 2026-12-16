import { Files, Terminal, Globe2, BookOpen, MessagesSquare } from "lucide-react";
import { argumentPairs } from "@/lib/toolSteps";

export type Station = "Desk" | "Files" | "Terminal" | "Web" | "Memory";

export function stationFor(step: { name: string; arguments: string }): Station {
  if (step.name === "shell") return "Terminal";
  if (step.name.startsWith("web_")) return "Web";
  if (argumentPairs(step.arguments).some(([key, value]) => key === "path" && /^memory(\/|$)/.test(value))) return "Memory";
  if (["read", "write", "rename", "list", "search", "delete", "edit"].includes(step.name)) return "Files";
  return "Desk";
}

export function SymbolFor({ name }: { name: Station }) {
  const Icon = { Files, Terminal, Web: Globe2, Memory: BookOpen, Desk: MessagesSquare }[name];
  return <Icon size={20} strokeWidth={1.65} className="station-icon" aria-hidden="true" />;
}
