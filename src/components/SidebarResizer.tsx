import { useState } from "react";
import { clampSidebar, setView, SIDEBAR, useView } from "../view";

/** A thin handle on the sidebar's right edge: drag it, or use the arrow keys. */
export function SidebarResizer() {
  const width = useView((v) => v.sidebarWidth);
  const [dragging, setDragging] = useState(false);
  const set = (px: number) => setView({ sidebarWidth: clampSidebar(px) });

  return (
    <div
      className={`resizer${dragging ? " dragging" : ""}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuemin={SIDEBAR.min}
      aria-valuemax={SIDEBAR.max}
      aria-valuenow={clampSidebar(width)}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={(e) => dragging && set(e.clientX)}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onDoubleClick={() => set(SIDEBAR.initial)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") set(width - 16);
        else if (e.key === "ArrowRight") set(width + 16);
        else if (e.key === "Home") set(SIDEBAR.initial);
        else return;
        e.preventDefault();
      }}
    />
  );
}
