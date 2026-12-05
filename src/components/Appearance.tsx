import { useEffect, useRef } from "react";
import { SIZES, setView, useView, WIDTHS, type View } from "../view";

export function Appearance() {
  const { theme, font, size, width } = useView();
  const panel = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) panel.current?.removeAttribute("open");
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  return (
    <details className="appearance" ref={panel}>
      <summary title="Theme, font and line width">Aa</summary>
      <div className="panel">
        <label>
          Theme
          <select value={theme} onChange={(e) => setView({ theme: e.target.value as View["theme"] })}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
        <label>
          Font
          <select value={font} onChange={(e) => setView({ font: e.target.value as View["font"] })}>
            <option value="serif">Serif</option>
            <option value="sans">Sans serif</option>
            <option value="mono">Monospace</option>
          </select>
        </label>
        <label>
          Text size ({size})
          <input type="range" {...SIZES} value={size} onChange={(e) => setView({ size: Number(e.target.value) })} />
        </label>
        <label>
          Line width ({width})
          <input type="range" {...WIDTHS} value={width} onChange={(e) => setView({ width: Number(e.target.value) })} />
        </label>
      </div>
    </details>
  );
}
