import * as app from "../bookApp";
import { locate } from "../comments";
import type { Comment } from "../store/BookStore";
import { Icon } from "./Icons";
import { closeMenu, Menu } from "./Menu";

interface Props {
  comments: Comment[];
  text: string;
  /** A fresh menu for each chapter, so it never stays open over another. */
  menuKey: string;
  onAdd(): void;
  onGo(from: number, to: number): void;
}

function Item({ c, text, onGo }: { c: Comment; text: string; onGo: Props["onGo"] }) {
  const at = locate(text, c);
  return (
    <div className={`comment${c.resolved ? " done" : ""}`}>
      <span className="quote">“{c.quote.length > 120 ? `${c.quote.slice(0, 120)}…` : c.quote}”</span>
      <span className="body">{c.body}</span>
      {!at && <span className="lost">The words were changed or removed, so this comment can no longer be placed.</span>}
      <span className="buttons">
        <button disabled={!at} onClick={(e) => { closeMenu(e); if (at) onGo(at.from, at.to); }}>Go to</button>
        <button onClick={() => void app.resolveComment(c, !c.resolved)}>{c.resolved ? "Reopen" : "Resolve"}</button>
        <button onClick={(e) => { closeMenu(e); void app.editComment(c); }}>Edit…</button>
        <button className="danger" onClick={(e) => { closeMenu(e); void app.deleteComment(c); }}>Delete…</button>
      </span>
    </div>
  );
}

/** The comments on the chapter or note on screen. */
export function Comments({ comments, text, menuKey, onAdd, onGo }: Props) {
  const open = comments.filter((c) => !c.resolved);
  const done = comments.filter((c) => c.resolved);
  return (
    <Menu key={menuKey} label={<><Icon name="comments" />{open.length > 0 && <span className="count"> {open.length}</span>}</>} title="Comments on this text" className="comments-menu">
      <button onClick={(e) => { closeMenu(e); onAdd(); }} title="Select words in the text first">Comment on the selection…</button>
      {comments.length === 0 && <p className="muted hint">No comments yet. Select words, right-click and choose Comment.</p>}
      {open.map((c) => <Item key={c.id} c={c} text={text} onGo={onGo} />)}
      {done.length > 0 && <p className="muted hint">Resolved</p>}
      {done.map((c) => <Item key={c.id} c={c} text={text} onGo={onGo} />)}
    </Menu>
  );
}
