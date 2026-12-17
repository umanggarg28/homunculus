import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

// The key index.html reads before the first paint, so the page never flashes the
// other theme while the app loads.
const KEY = "homunculus-theme";
const LIGHT = "(prefers-color-scheme: light)";
const GROUND: Record<Theme, string> = { dark: "#0a1016", light: "#f4f7fa" };

function stored(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

const system = (): Theme => (matchMedia(LIGHT).matches ? "light" : "dark");

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", GROUND[theme]);
}

/** The theme in use and a switch for it. A choice made with the switch is kept; until
 *  then the theme follows the system's, including when the system changes. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => stored() ?? system());

  useEffect(() => apply(theme), [theme]);

  useEffect(() => {
    const query = matchMedia(LIGHT);
    const follow = () => {
      if (!stored()) setTheme(system());
    };
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, []);

  const toggle = () => {
    const next: Theme = theme === "light" ? "dark" : "light";
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Without storage the switch still works for this tab.
    }
    setTheme(next);
  };
  return [theme, toggle];
}
