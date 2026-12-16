import { Moon, Sun } from "lucide-react";
import { useState } from "react";

export function ThemeSwitch() {
  const [light, setLight] = useState(() => document.documentElement.dataset.theme === "light");
  const label = light ? "Switch to dark theme" : "Switch to light theme";
  function toggle() {
    const next = light ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#101010" : "#f2f5fb");
    setLight(!light);
    try {
      localStorage.setItem("homunculus-theme", next);
    } catch {
      // The current tab can still switch themes when storage is unavailable.
    }
  }
  return (
    <button className="theme-switch" type="button" onClick={toggle} title={label} aria-label={label}>
      {light ? <Moon size={17} /> : <Sun size={17} />}
    </button>
  );
}
