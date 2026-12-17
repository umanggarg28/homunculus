/** The focus frame: corner brackets that show where the agent is looking.
 *
 *  It is one element over the whole app, moved by hand rather than rendered by React,
 *  because it has to follow layout every frame (scrolling, collapsing rows, resizing)
 *  and React would re-render far more than it moves. Short moves slide; long jumps fade
 *  out and back in at the target, so it never sweeps across content it is not reading.
 *  Its tag only shows once it has landed. */

/** Moves further than this fade instead of sliding. */
const FAR_PX = 220;
/** How long a slide takes, matching the CSS transition. */
const LAND_MS = 480;
const PAD = 7;

export interface Gaze {
  /** Look at `el`, with a short tag in words. `fast` moves at once, with no slide. */
  aim(el: Element | null, tag?: string, fast?: boolean): void;
  /** Follow `el`'s layout this frame without starting a new look. */
  place(): void;
  /** Look away and clear the tag, at once. */
  reset(): void;
  dispose(): void;
}

/** `onPlace` hears where the frame lands, in the root's coordinates. */
export function createGaze(
  root: HTMLElement,
  frame: HTMLElement,
  tone: () => string,
  onPlace?: (centre: { x: number; y: number }) => void,
): Gaze {
  const label = frame.querySelector("b")!;
  let target: Element | null = null;
  let tag = "";
  let landT = 0;
  let jumpT = 0;

  // Two frames, so the browser has painted the new position before transitions return.
  const afterPaint = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

  function place(fast = true) {
    if (!target || !target.isConnected) return frame.classList.remove("on");
    const box = root.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    if (!r.width) return frame.classList.remove("on");
    let x = r.left - box.left - PAD;
    let y = r.top - box.top - PAD;
    let w = r.width + PAD * 2;
    let h = r.height + PAD * 2;
    // Stay inside every scrolling container on the way up, so the frame never sits over
    // a header or a neighbouring pane.
    for (let sc = target.parentElement; sc && sc !== root; sc = sc.parentElement) {
      const overflow = getComputedStyle(sc).overflowY;
      if (overflow !== "auto" && overflow !== "scroll") continue;
      const q = sc.getBoundingClientRect();
      const left = q.left - box.left + 2;
      const top = q.top - box.top + 2;
      const nx = Math.max(x, left);
      const ny = Math.max(y, top);
      w = Math.min(x + w, q.right - box.left - 2) - nx;
      h = Math.min(y + h, q.bottom - box.top - 2) - ny;
      x = nx;
      y = ny;
    }
    if (w < 8 || h < 8) return frame.classList.remove("on");
    frame.dataset.pos = y < 34 ? "below" : "";
    frame.classList.toggle("fast", fast);
    Object.assign(frame.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    label.textContent = tag;
    frame.classList.add("on");
    onPlace?.({ x: x + w / 2, y: y + h / 2 });
  }

  function appear() {
    frame.classList.add("cut", "fresh");
    setTimeout(() => frame.classList.remove("fresh"), 300);
    afterPaint(() => frame.classList.remove("cut"));
  }

  function aim(el: Element | null, words = "", fast = false) {
    const was = frame.classList.contains("on");
    target = el;
    tag = words;
    clearTimeout(jumpT);
    frame.classList.remove("blink");
    if (!was) frame.dataset.tone = tone();
    let far = false;
    if (was && el && !fast) {
      const a = frame.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      far = Math.hypot(b.left - a.left, b.top - a.top) > FAR_PX;
    }
    if (far) {
      frame.classList.add("blink", "moving");
      jumpT = window.setTimeout(() => {
        appear();
        place(true);
        frame.classList.remove("blink");
      }, 140);
    } else {
      if (!fast && was) frame.classList.add("moving");
      if (!was) appear();
      place(fast);
    }
    clearTimeout(landT);
    landT = window.setTimeout(
      () => {
        frame.dataset.tone = tone();
        frame.classList.remove("moving");
      },
      fast ? 0 : LAND_MS,
    );
  }

  function reset() {
    target = null;
    tag = "";
    clearTimeout(jumpT);
    clearTimeout(landT);
    frame.classList.add("cut");
    frame.classList.remove("on", "moving", "blink");
    label.textContent = "";
    afterPaint(() => frame.classList.remove("cut"));
  }

  const follow = () => place(true);
  const resize = new ResizeObserver(follow);
  resize.observe(root);
  // Scrolling inside any pane moves what the frame is on.
  root.addEventListener("scroll", follow, { capture: true, passive: true });

  return {
    aim,
    place: follow,
    reset,
    dispose() {
      resize.disconnect();
      root.removeEventListener("scroll", follow, { capture: true });
      clearTimeout(jumpT);
      clearTimeout(landT);
    },
  };
}
