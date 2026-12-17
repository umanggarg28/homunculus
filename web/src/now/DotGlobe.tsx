import { useEffect, useRef } from "react";

/** The agent's globe: a sphere of square points, since squares stand for the agent. How
 *  it moves says what the agent is doing. It turns slowly at rest, faster while thinking
 *  and faster still while working, when a short trail also orbits it; it nearly stops
 *  and breathes in amber while it waits on the operator, and swells once in mint when a
 *  job is done. Every globe on the page is painted by one frame loop. */

const N = 170;
// Points spread evenly over the sphere by the golden angle.
const POINTS: [number, number, number][] = Array.from({ length: N }, (_, i) => {
  const y = 1 - (i / (N - 1)) * 2;
  const r = Math.sqrt(1 - y * y);
  const th = i * 2.399963;
  return [Math.cos(th) * r, y, Math.sin(th) * r];
});
const SPEED: Record<string, number> = { working: 0.0011, thinking: 0.0008, waiting: 0.0001 };
const REST_SPEED = 0.00028;
const TILT = 0.38;

interface Entry {
  canvas: HTMLCanvasElement;
  /** Always the ink colour, for the brand mark. */
  still: boolean;
}

const globes = new Set<Entry>();
let rot = 0;
let orbit = 0;
let last = 0;
let raf = 0;

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function paint({ canvas, still }: Entry, t: number) {
  const root = canvas.closest<HTMLElement>(".hx");
  const w = canvas.clientWidth;
  if (!root || !w) return;
  const dpr = devicePixelRatio || 1;
  const tiny = w < 40;
  if (canvas.width !== Math.round(w * dpr)) canvas.width = canvas.height = Math.round(w * dpr);
  const g = canvas.getContext("2d");
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, w);
  const css = getComputedStyle(root);
  const colour = (name: string) => css.getPropertyValue(name).trim();
  const state = root.dataset.state ?? "ready";
  const hue =
    still || state === "ready"
      ? colour("--ink")
      : state === "waiting"
        ? colour("--attn")
        : state === "done"
          ? colour("--ok")
          : state === "stuck"
            ? colour("--bad")
            : colour("--agent");
  const back = colour("--rule-2");
  const breathe = state === "waiting" ? 1 + 0.035 * Math.sin(t / 220) : 1;
  const swell = state === "done" ? 1 + 0.05 * Math.max(0, Math.sin(t / 300)) : 1;
  const R = w * (tiny ? 0.44 : 0.4) * breathe * swell;
  const c = w / 2;
  const [ct, st, cr, sr] = [Math.cos(TILT), Math.sin(TILT), Math.cos(rot), Math.sin(rot)];
  const box = w >= 100 ? 3.4 : tiny ? 2.1 : 2.2;
  const projected = (tiny ? POINTS.filter((_, i) => i % 3 === 0) : POINTS)
    .map(([x, y, z]) => {
      const x1 = x * cr - z * sr;
      const z1 = x * sr + z * cr;
      return [c + x1 * R, c + (y * ct - z1 * st) * R, y * st + z1 * ct, y] as const;
    })
    .sort((a, b) => a[2] - b[2]);
  for (const [x, y, z, y0] of projected) {
    let alpha = 0.22 + (0.78 * (z + 1)) / 2;
    if (state === "thinking" && !still) alpha *= 0.55 + 0.45 * Math.max(0, Math.sin(y0 * 5 - t / 260));
    const k = box * (0.55 + (0.45 * (z + 1)) / 2);
    g.globalAlpha = alpha;
    g.fillStyle = z > -0.1 ? hue : back;
    g.fillRect(x - k / 2, y - k / 2, k, k);
  }
  if (state === "working" && !tiny && !still) {
    for (let j = 0; j < 7; j++) {
      const a = orbit - j * 0.16;
      const x = c + Math.cos(a) * R * 1.18;
      const y = c + Math.sin(a) * R * 0.42 - Math.cos(a) * R * 0.12;
      const k = box * 1.4 * (1 - j / 9);
      g.globalAlpha = 1 - j / 7;
      g.fillStyle = hue;
      g.fillRect(x - k / 2, y - k / 2, k, k);
    }
  }
  g.globalAlpha = 1;
}

function frame(t: number) {
  const dt = Math.min(64, t - (last || t));
  last = t;
  const state = document.querySelector<HTMLElement>(".hx")?.dataset.state ?? "ready";
  const reduce = calm();
  if (!reduce) {
    rot += dt * (SPEED[state] ?? REST_SPEED);
    orbit += dt * 0.0042;
  }
  globes.forEach((entry) => paint(entry, reduce ? 0 : t));
  raf = globes.size ? requestAnimationFrame(frame) : 0;
}

function add(entry: Entry) {
  globes.add(entry);
  if (!raf) raf = requestAnimationFrame(frame);
}

export function DotGlobe({ className = "globe", still = false }: { className?: string; still?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current) return;
    const entry = { canvas: canvas.current, still };
    add(entry);
    return () => {
      globes.delete(entry);
    };
  }, [still]);
  return <canvas className={className} ref={canvas} aria-hidden="true" />;
}
