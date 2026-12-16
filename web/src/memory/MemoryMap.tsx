import { useEffect, useState } from "react";

import { memoryApi, type MemoryPageInfo } from "@/lib/api";

import { numberSources, parsePage } from "./wiki";

// Only read pages in the visible group. A shared name or keyword isn't
// evidence that two claims came from the same source.
export function usePageSources(pages: MemoryPageInfo[], current: string) {
  const [links, setLinks] = useState<Record<string, string[]>>({});

  const count = 6;
  const offset = Math.max(0, Math.floor(pages.findIndex((p) => p.path === current) / count) * count);

  useEffect(() => {
    let live = true;
    Promise.all(
      pages.slice(offset, offset + count).map(async (page) => {
        const data = await memoryApi.page(page.path).catch(() => null);
        return [page.path, data ? numberSources(parsePage(data.text)) : undefined] as const;
      }),
    ).then((entries) => {
      if (live)
        setLinks(
          Object.fromEntries(entries.filter((entry): entry is readonly [string, string[]] => entry[1] !== undefined)),
        );
    });
    return () => {
      live = false;
    };
  }, [pages, offset]);
  return links;
}
export function PageSources({
  links,
  pages,
  path,
}: {
  links: Record<string, string[]>;
  pages: MemoryPageInfo[];
  path: string;
}) {
  const sources = links[path];
  if (!sources?.length) return null;
  const shared = pages.filter((other) => other.path !== path && sources.some((src) => links[other.path]?.includes(src)));
  return (
    <span className="source-count" title={sources.join("\n")}>
      {sources.length} {sources.length === 1 ? "source" : "sources"}
      {shared.length > 0 && " · Shared with " + shared.map((other) => other.title).join(", ")}
    </span>
  );
}
