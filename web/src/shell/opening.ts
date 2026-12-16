/** The room settles in once per session. The composer stays usable throughout. */
export function playOpening() {
  const root = document.documentElement;
  if (root.dataset.intro !== "0") return;
  const timer = setTimeout(() => (root.dataset.intro = "done"), 950);
  return () => clearTimeout(timer);
}
