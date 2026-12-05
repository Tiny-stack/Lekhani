import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";

interface Props {
  label: ReactNode;
  title: string;
  className?: string;
  children: ReactNode;
}

/** For items that should close their menu once chosen. */
export const closeMenu = (e: MouseEvent) => e.currentTarget.closest("details")?.removeAttribute("open");

/** A button that opens a small panel. Clicking elsewhere or Esc closes it. */
export function Menu({ label, title, className = "", children }: Props) {
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = () => menu.current?.removeAttribute("open");
    const outside = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !menu.current?.open) return;
      close();
      menu.current.querySelector("summary")!.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  return (
    <details className={`menu ${className}`} ref={menu}>
      <summary title={title} aria-label={title}>{label}</summary>
      <div className="panel">{children}</div>
    </details>
  );
}
