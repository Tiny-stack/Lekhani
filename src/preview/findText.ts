/** Finds the `nth` (from 0) place in `root` where `text` is written, ignoring differences in white space. */
export function findText(root: Node, text: string, nth = 0): Range | null {
  const marks: { node: Text; offset: number }[] = [];
  let flat = "";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const value = node.data;
    for (let i = 0; i < value.length; i++) {
      const space = /\s/.test(value[i]);
      if (space && (flat === "" || flat.endsWith(" "))) continue; // collapse runs of white space
      flat += space ? " " : value[i];
      marks.push({ node, offset: i });
    }
  }
  const wanted = text.replace(/\s+/g, " ").trim();
  if (!wanted) return null;
  let at = -1;
  for (let k = 0; k <= nth; k++) {
    at = flat.indexOf(wanted, at + 1);
    if (at < 0) return null;
  }
  const start = marks[at];
  const end = marks[at + wanted.length - 1];
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset + 1);
  return range;
}
