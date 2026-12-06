import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface ContextItem {
  label: string;
  run(): void;
  disabled?: boolean;
}

/** A small menu where the mouse was clicked. Any click elsewhere, a key or scrolling closes it. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: ContextItem[]; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });

  // Keep it inside the window.
  useLayoutEffect(() => {
    const { width, height } = box.current!.getBoundingClientRect();
    setPlace({ left: Math.max(4, Math.min(x, window.innerWidth - width - 4)), top: Math.max(4, Math.min(y, window.innerHeight - height - 4)) });
  }, [x, y]);

  useEffect(() => {
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    window.addEventListener("wheel", onClose, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("wheel", onClose);
    };
  }, [onClose]);

  return (
    <div className="context-menu" role="menu" ref={box} style={place}>
      {items.map((item) => (
        <button key={item.label} role="menuitem" disabled={item.disabled} onClick={() => { onClose(); item.run(); }}>{item.label}</button>
      ))}
    </div>
  );
}
