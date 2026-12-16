import { useLayoutEffect, useRef } from "react";

// A bent line in the gutter links the sentence to its source without obscuring either.
export function SourceTrace({ index, action, row }: { index: number | "request"; action: boolean; row?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const svg = ref.current!;
    const root = svg.closest(".lb")!;
    const pane = root.querySelector(".lb-main")!;
    const submitted = index === "request";
    const file = root.querySelector(submitted ? ".lb-work .viz-data" : ".lb-file");
    if (!file) return;
    const log = root.querySelector(".lb-scroll")!;
    const path = svg.querySelector("path")!;
    const [dot, anchor] = svg.querySelectorAll("circle");
    const update = () => {
      // The formatted reader and raw source replace each other's DOM when toggled.
      const origin = log.querySelector(action ? `[data-action="${index}"]` : `[data-origin="${index}"] span`);
      const target = file.querySelector(
        submitted
          ? "tr[data-picked=true]"
          : action
            ? ".surface header h3"
            : row != null
              ? ".lb-data tr[data-selected=true]"
              : "mark",
      );
      const page = target?.closest(submitted ? ".viz-scroll" : action ? ".surface" : ".sheet-body")?.getBoundingClientRect();
      const bounds = log.getBoundingClientRect();
      const a = origin && Array.from(origin.getClientRects()).sort((a, b) => a.left - b.left)[0];
      const b = target?.getBoundingClientRect();
      if (
        !a ||
        !b ||
        !page ||
        a.bottom > bounds.bottom ||
        a.top < bounds.top ||
        b.top < page.top ||
        b.bottom > page.bottom ||
        page.right > bounds.left
      ) {
        svg.style.visibility = "hidden";
        return;
      }
      // A connector through a sentence can make an unrelated clause look sourced.
      const column = origin?.closest(".md")?.getBoundingClientRect().left ?? a.left;
      const x = action ? a.left - 1 : Math.min(column, a.left) - 9;
      const y = a.top + a.height / 2;
      anchor.setAttribute("cx", String(x));
      anchor.setAttribute("cy", String(y));
      const end = action || submitted ? page.right - 1 : Math.min(page.right - 4, b.right + 9);
      const to = b.top + b.height / 2;
      const mid = (pane.getBoundingClientRect().left + page.right) / 2;
      const r = Math.max(0, Math.min(16, x - mid, mid - end, Math.abs(to - y) / 2));
      const turn = Math.sign(to - y) * r;
      svg.style.visibility = "visible";
      path.setAttribute(
        "d",
        `M${x} ${y} H${mid + r} Q${mid} ${y} ${mid} ${y + turn} V${to - turn} Q${mid} ${to} ${mid - r} ${to} H${end}`,
      );
      dot.setAttribute("cx", String(end));
      dot.setAttribute("cy", String(to));
    };
    update();
    const observer = new ResizeObserver(update);
    for (const node of [file, log, pane, ...log.children]) observer.observe(node);
    const changes = new MutationObserver(update);
    changes.observe(file, { childList: true, subtree: true });
    changes.observe(log, { childList: true, subtree: true });
    root.addEventListener("scroll", update, true);
    return () => {
      observer.disconnect();
      changes.disconnect();
      root.removeEventListener("scroll", update, true);
    };
  }, [index, action, row]);
  return (
    <svg ref={ref} className="lb-trace" aria-hidden="true" style={{ visibility: "hidden" }}>
      <path fill="none" stroke="currentColor" pathLength="1" />
      <circle fill="currentColor" r="3" />
      <circle fill="currentColor" r="2.5" />
    </svg>
  );
}
