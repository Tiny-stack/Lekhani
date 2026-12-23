import { Menu } from "./Menu";
import { SIZES, SPACINGS, THEMES, setView, useView, WIDTHS, zoom as zoomBy, type View } from "../view";

export function Appearance() {
  const { theme, font, size, width, spacing, zoom, spell, typewriter, lineNumbers, live } = useView();

  return (
    <Menu label="Aa" title="Theme, font, line width and zoom" className="appearance">
        <div className="zoom" role="group" aria-label="Zoom">
          <span>Zoom</span>
          <button aria-label="Zoom out" title="Ctrl+−" onClick={() => zoomBy(-1)}>−</button>
          <button title="Reset (Ctrl+0)" onClick={() => zoomBy(0)}>{zoom}%</button>
          <button aria-label="Zoom in" title="Ctrl++" onClick={() => zoomBy(1)}>+</button>
        </div>
        <label>
          Theme
          <select value={theme} onChange={(e) => setView({ theme: e.target.value as View["theme"] })}>
            {Object.entries(THEMES).map(([group, themes]) => (
              <optgroup key={group} label={group}>
                {themes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </optgroup>
            ))}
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
        <label>
          Line spacing ({spacing.toFixed(1)})
          <input type="range" {...SPACINGS} value={spacing} onChange={(e) => setView({ spacing: Number(e.target.value) })} />
        </label>
        <label className="check" title="Hides the Markdown signs (#, **, >) except on the line you are writing, and shows headings, quotes and links as they will look. The file is not changed.">
          <input type="checkbox" checked={live} onChange={(e) => setView({ live: e.target.checked })} />
          Live formatting (experimental)
        </label>
        <label className="check" title="Keeps the line you are writing in the middle of the screen">
          <input type="checkbox" checked={typewriter} onChange={(e) => setView({ typewriter: e.target.checked })} />
          Typewriter scrolling
        </label>
        <label className="check" title="Numbers the lines of the text in Write and Split">
          <input type="checkbox" checked={lineNumbers} onChange={(e) => setView({ lineNumbers: e.target.checked })} />
          Line numbers
        </label>
        <label className="check">
          <input type="checkbox" checked={spell} onChange={(e) => setView({ spell: e.target.checked })} />
          Check spelling
        </label>
    </Menu>
  );
}
