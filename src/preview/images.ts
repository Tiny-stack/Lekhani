/** Matches `![alt](destination "title")`. The Rust side reads the same form. */
export const IMAGE = /!\[(?:\\.|[^\]\\\n])*\]\((?:\\.|"(?:\\.|[^"\\\n])*"|[^()"\\\n]|\([^()\n]*\))*\)/g;

/** The Markdown for an image in the book's `images` folder. */
export function imageMarkdown(name: string, description: string, title: string): string {
  const alt = description.trim().replace(/[\\[\]<*_`]/g, "\\$&");
  const caption = title.trim().replace(/[\\"]/g, "\\$&");
  return `![${alt}](images/${name}${caption && ` "${caption}"`})`;
}

/** A first description, taken from the chosen file's name. */
export const describe = (file: string) => file.replace(/\.[^.]*$/, "").replace(/[-_]+/g, " ").trim();
