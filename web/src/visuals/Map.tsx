import { useId, useLayoutEffect, useRef, useState } from "react";
import { mesh } from "topojson-client";
import land from "world-atlas/land-50m.json";
import type { Topology } from "topojson-specification";
import type { Grid } from "./model";

const topology = land as unknown as Topology;
const coast = mesh(topology)
  .coordinates.map((line) => "M" + line.map(([lon, lat]) => lon.toFixed(2) + "," + (-lat).toFixed(2)).join("L"))
  .join("");
// Fit the coast to the supplied coordinates. Keep text and hit targets in screen pixels.
export default function MapView({ data, row, select }: { data: Grid; row: number; select: (i: number) => void }) {
  const id = useId().replace(/:/g, "");
  const svg = useRef<SVGSVGElement>(null);
  const [[width, height], size] = useState([480, 240]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: b }]) => {
      if (b.width && b.height) size([b.width, b.height]);
    });
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);
  const xs = data.rows.map((r) => +r[data.lon]),
    ys = data.rows.map((r) => -r[data.lat]);
  const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  const span = (v: number[]) => Math.max(...v) - Math.min(...v);
  const scale = Math.max(
    0.1,
    Math.min((width - 90) / Math.max(2, span(xs) * 1.12), (height - 70) / Math.max(2, span(ys) * 1.14)),
  );
  const left = width / 2 - mid(xs) * scale,
    top = height / 2 - mid(ys) * scale;
  const points = xs.map((x, i) => [left + x * scale, top + ys[i] * scale]);
  const order = data.time >= 0 && span(xs) < 180;
  const [cx, cy] = points[row];
  // Give the selected stop first choice of space. Dense maps can still use the numbered keys.
  const boxes: number[][] = [];
  const labels = [row, ...points.map((_, i) => i).filter((i) => i !== row)].map((i) => {
    if (
      i !== row &&
      (points.length > 8 || points.some(([x, y], j) => j !== i && Math.hypot(x - points[i][0], y - points[i][1]) < 32))
    )
      return null;
    const [x, y] = points[i];
    const label = data.rows[i][data.label];
    const limit = Math.max(5, Math.min(24, Math.floor(width / 18)));
    const full = label.length > limit ? label.slice(0, limit - 1) + "…" : label;
    const above = y < height / 2 ? -1 : 1;
    for (const text of [full, String(i + 1)]) {
      const w = text.length * 4.5 + 5;
      const places = [
        [x, y + above * 23],
        [x + w + 16, y],
        [x - w - 16, y],
        [x, y - above * 23],
      ];
      for (const [tx, ty] of places) {
        const l = Math.max(w + 3, Math.min(width - w - 3, tx));
        if (
          ty < 11 ||
          ty > height - 11 ||
          boxes.some(([a, b, c]) => Math.abs(a - l) < c + w && Math.abs(ty - b) < 20) ||
          points.some(([px, py]) => Math.abs(px - l) < w + 9 && Math.abs(py - ty) < 17)
        )
          continue;
        boxes.push([l, ty, w]);
        return { i, x: l, y: ty, text };
      }
      if (i === row) return { i, x: width / 2, y: 16, text: full };
    }
    return null;
  });
  const grid = scale * Math.pow(2, Math.round(Math.log2(86 / scale)));
  return (
    <svg ref={svg} role="group" aria-label="Recorded coordinates" className="viz-map" viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <path
          id={id + "land"}
          d={coast}
          transform={`translate(${left} ${top}) scale(${scale})`}
          vectorEffect="non-scaling-stroke"
          fillRule="evenodd"
          strokeLinejoin="round"
        />
        <linearGradient
          id={id + "relief"}
          x1="0"
          y1="0"
          x2="1"
          y2="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform={`scale(${width} ${height})`}
        >
          <stop stopColor="var(--land)" />
          <stop offset=".55" stopColor="var(--map-center)" />
          <stop offset="1" stopColor="var(--land)" />
        </linearGradient>
        <pattern id={id} x={left % grid} y={top % grid} width={grid} height={grid} patternUnits="userSpaceOnUse">
          <path d={`M0 ${grid}V0H${grid}`} fill="none" stroke="var(--coast)" opacity=".4" />
          <path d="M0 4V0H4" fill="none" stroke="var(--coast)" />
        </pattern>
      </defs>
      <g fill="none" stroke="var(--coast)" strokeWidth="1">
        <use href={"#" + id + "land"} strokeWidth="42" opacity=".065" />
        <use href={"#" + id + "land"} strokeWidth="24" opacity=".09" />
        <use href={"#" + id + "land"} strokeWidth="10" opacity=".13" />
        <use href={"#" + id + "land"} fill={"url(#" + id + "relief)"} />
      </g>
      <rect width={width} height={height} fill={"url(#" + id + ")"} />
      <circle cx={cx} cy={cy} r="23" fill="var(--signal)" opacity=".13" />
      {order && (
        <polyline
          points={points.map((p) => p.join(",")).join(" ")}
          fill="none"
          stroke="var(--map-route)"
          strokeWidth="2"
          strokeDasharray="5 4"
        />
      )}
      {points.map(([x, y], i) => (
        <g
          key={i}
          role="button"
          aria-pressed={i === row}
          aria-label={"Locate " + data.rows[i][data.label]}
          tabIndex={0}
          onClick={() => select(i)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              select(i);
            }
          }}
        >
          <title>{data.rows[i][data.label]}</title>
          <circle cx={x} cy={y} r="13" fill="transparent" />
          <circle
            cx={x}
            cy={y}
            r={i === row ? 7 : 5}
            fill={i === row ? "var(--map-route)" : "var(--ink-deep)"}
            stroke="var(--land)"
            strokeWidth="1.5"
          />
        </g>
      ))}
      <g
        pointerEvents="none"
        fontSize="13"
        fontWeight="600"
        stroke="var(--land)"
        strokeWidth="4"
        paintOrder="stroke"
        textAnchor="middle"
      >
        {labels.map(
          (label) =>
            label && (
              <text
                key={label.i}
                x={label.x}
                y={label.y + 5}
                fill={label.i === row ? "var(--map-route)" : "var(--ink-deep)"}
                fontSize={label.i === row ? 15 : 13}
              >
                {label.text}
              </text>
            ),
        )}
      </g>
      <circle pointerEvents="none" cx={cx} cy={cy} r="12" stroke="var(--map-route)" strokeWidth="1.5" fill="none" />
    </svg>
  );
}
