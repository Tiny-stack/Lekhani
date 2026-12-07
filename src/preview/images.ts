/** Matches `![alt](destination "title")`. The Rust side reads the same form. */
export const IMAGE = /!\[(?:\\.|[^\]\\\n])*\]\((?:\\.|"(?:\\.|[^"\\\n])*"|[^()"\\\n]|\([^()\n]*\))*\)/g;

export type Align = "left" | "center" | "right";

/** How an image is placed: a width as a percentage of the text (10 to 99; none means full width), and where it sits. */
export interface Placement {
  width?: number;
  align: Align;
}

/** What an image link points to: a name in `images/`, then optionally `#w=50&a=right`. The Rust side reads the same. */
export function parseTarget(destination: string): ({ name: string } & Placement) | null {
  const hash = destination.indexOf("#");
  const path = hash < 0 ? destination : destination.slice(0, hash);
  let name: string;
  try {
    name = decodeURIComponent(path);
  } catch {
    return null;
  }
  const match = /^images\/([^/\\:]+)$/.exec(name);
  if (!match || match[1].startsWith(".")) return null;
  const result: { name: string } & Placement = { name: match[1], align: "center" };
  for (const pair of (hash < 0 ? "" : destination.slice(hash + 1)).split("&")) {
    const [key, value] = pair.split("=");
    if (key === "w" && /^\d{2}$/.test(value) && Number(value) >= 10) result.width = Number(value);
    else if (key === "a" && (value === "left" || value === "right")) result.align = value;
  }
  return result;
}

/**
 * The picture files a pasted text names, if it is nothing but such names: one or more lines, each
 * a `file://` address or a full path that ends like a picture. Null for any other text.
 */
export function pastedFileLines(text: string): string[] | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  if (!lines.length || lines.length > 20) return null;
  const picture = /\.(png|jpe?g|gif|webp)$/i;
  return lines.every((l) => picture.test(l) && (/^file:\/\//i.test(l) || /^(\/|[A-Za-z]:[\\/])/.test(l))) ? lines : null;
}

/** The part of an image link after the name: `#w=50&a=right`, or nothing for the plain default. */
export function optionsText({ width, align }: Placement): string {
  const parts = [width && width < 100 ? `w=${width}` : "", align !== "center" ? `a=${align}` : ""].filter(Boolean);
  return parts.length ? `#${parts.join("&")}` : "";
}

/** The Markdown for an image in the book's `images` folder. */
export function imageMarkdown(name: string, description: string, title: string, placement: Placement = { align: "center" }): string {
  const alt = description.trim().replace(/[\\[\]<*_`]/g, "\\$&");
  const caption = title.trim().replace(/[\\"]/g, "\\$&");
  return `![${alt}](images/${name}${optionsText(placement)}${caption && ` "${caption}"`})`;
}

/** The placement written in an image's Markdown, or the default. */
export function placementOf(markdown: string): Placement {
  const destination = /\]\(<?([^\s)>"]*)/.exec(markdown)?.[1] ?? "";
  const { width, align } = parseTarget(destination) ?? { align: "center" as Align };
  return { width, align };
}

/** The same image with a new placement. Null if its link is not in the usual form. */
export function withPlacement(markdown: string, placement: Placement): string | null {
  const found = /(\]\(<?images\/[^\s)>"#]*)(#[^\s)>"]*)?/.exec(markdown);
  if (!found) return null;
  return markdown.slice(0, found.index) + found[1] + optionsText(placement) + markdown.slice(found.index + found[0].length);
}

/** A first description, taken from the chosen file's name. */
export const describe = (file: string) => file.replace(/\.[^.]*$/, "").replace(/[-_]+/g, " ").trim();
