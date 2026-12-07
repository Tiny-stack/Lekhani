//! A Model Context Protocol server, so an agent such as Claude Code or Codex can work on one book.
//!
//! The agent starts it: `lekhani --mcp <book folder>`, talking JSON lines over standard input and
//! output. It can see only that book, and it can read, add, move, rename and edit chapters but
//! never delete anything. A version of the text is kept before each change, and the whole thing
//! does nothing unless the writer has turned agent access on for the book.

use std::io::{BufRead, Write};
use std::path::Path;

use serde_json::{json, Value};

use crate::book::Book;
use crate::error::{Error, Result};

const VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];
/// The most text one write may carry.
const MAX_TEXT: usize = 2 * 1024 * 1024;
const MAX_HITS: usize = 25;

const OFF: &str = "Agent access is turned off for this book. The writer can turn it on in Lekhani: sidebar ⋯ menu, Agent access…";

fn tool(name: &str, description: &str, properties: Value, required: &[&str], read_only: bool) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": { "type": "object", "properties": properties, "required": required },
        "annotations": { "readOnlyHint": read_only, "destructiveHint": false },
    })
}

fn tools() -> Vec<Value> {
    let id = json!({ "type": "string", "description": "The chapter's id, from list_chapters." });
    vec![
        tool("book_info", "The book's title and size.", json!({}), &[], true),
        tool("list_chapters", "Every chapter in order: id, number, title, word count, status, synopsis and part.", json!({}), &[], true),
        tool("read_chapter", "The Markdown text of one chapter.", json!({ "id": id }), &["id"], true),
        tool(
            "search",
            "Searches all chapters and notes for words. Returns the document's id and title and a snippet with matches between ** marks.",
            json!({ "query": { "type": "string" } }),
            &["query"],
            true,
        ),
        tool(
            "add_chapter",
            "Adds a chapter. It goes at the end unless `after` names a chapter. The text is optional Markdown without a title heading.",
            json!({
                "title": { "type": "string" },
                "text": { "type": "string", "description": "The chapter's text." },
                "after": { "type": "string", "description": "A chapter id to put the new chapter after, or \"start\" for the very beginning." },
            }),
            &["title"],
            false,
        ),
        tool(
            "write_chapter",
            "Replaces a chapter's whole text. The earlier text is kept in the chapter's history. Prefer replace_in_chapter for small edits.",
            json!({ "id": id, "text": { "type": "string" } }),
            &["id", "text"],
            false,
        ),
        tool(
            "replace_in_chapter",
            "Replaces one passage in a chapter. `find` must appear exactly once, so include enough words around it. The earlier text is kept in the chapter's history.",
            json!({ "id": id, "find": { "type": "string" }, "replace": { "type": "string" } }),
            &["id", "find", "replace"],
            false,
        ),
        tool(
            "rename_chapter",
            "Changes a chapter's title.",
            json!({ "id": id, "title": { "type": "string" } }),
            &["id", "title"],
            false,
        ),
        tool(
            "move_chapter",
            "Moves a chapter to after another chapter.",
            json!({ "id": id, "after": { "type": "string", "description": "The id of the chapter to follow, or \"start\" for the very beginning." } }),
            &["id", "after"],
            false,
        ),
        tool(
            "list_comments",
            "The writer's comments on a chapter or note (or on all of them when `id` is left out): id, the passage commented on, the comment, and whether it is resolved.",
            json!({ "id": { "type": "string", "description": "A chapter or note id. Omit for every comment." } }),
            &[],
            true,
        ),
        tool(
            "add_comment",
            "Leaves a comment on a passage for the writer to see beside the text, without changing the text. `quote` must appear exactly once in the chapter or note. Use this for suggestions and questions instead of editing the writer's words.",
            json!({ "id": id, "quote": { "type": "string", "description": "The exact words to comment on." }, "comment": { "type": "string" } }),
            &["id", "quote", "comment"],
            false,
        ),
        tool(
            "resolve_comment",
            "Marks a comment as done, or open again.",
            json!({ "comment_id": { "type": "string" }, "resolved": { "type": "boolean", "description": "Default true." } }),
            &["comment_id"],
            false,
        ),
        tool("list_notes", "The notes: world notes, timeline, to do, and the characters and places of the story bible.", json!({}), &[], true),
        tool("read_note", "The Markdown text of a note.", json!({ "id": { "type": "string", "description": "The note's id, from list_notes." } }), &["id"], true),
        tool(
            "write_note",
            "Replaces a note's whole text. The earlier text is kept in its history.",
            json!({ "id": { "type": "string" }, "text": { "type": "string" } }),
            &["id", "text"],
            false,
        ),
    ]
}

fn text_arg<'a>(args: &'a Value, name: &str) -> Result<&'a str> {
    args.get(name)
        .and_then(Value::as_str)
        .ok_or_else(|| Error::Invalid(format!("`{name}` is needed, as text")))
}

fn limited(text: &str) -> Result<&str> {
    if text.len() > MAX_TEXT {
        return Err(Error::Invalid("That text is too long for one change (2 MB).".into()));
    }
    Ok(text)
}

fn chapter_title(book: &Book, id: &str) -> Result<String> {
    book.list_chapters()?
        .into_iter()
        .find(|c| c.id == id)
        .map(|c| c.title)
        .ok_or_else(|| Error::NotFound(format!("There is no chapter with id {id}. Use list_chapters.")))
}

/// Saves `text` over a document, keeping what was there before.
fn overwrite(book: &Book, id: &str, text: &str) -> Result<()> {
    book.keep_before_agent(id)?;
    let revision = book.read_chapter(id)?.revision;
    book.save_chapter(id, limited(text)?, &revision)?;
    Ok(())
}

fn after(book: &Book, args: &Value) -> Result<Option<String>> {
    Ok(match args.get("after").and_then(Value::as_str) {
        Some("start") => None,
        Some(id) => Some(id.to_string()),
        // At the end by default.
        None => book.list_chapters()?.last().map(|c| c.id.clone()),
    })
}

/// Runs one tool and returns what to tell the agent. The caller holds the book's lock.
fn call(book: &Book, name: &str, args: &Value) -> Result<Value> {
    match name {
        "book_info" => {
            let info = book.info()?;
            let chapters = book.list_chapters()?;
            Ok(json!({ "title": info.title, "chapters": chapters.len(), "words": chapters.iter().map(|c| c.words).sum::<usize>() }))
        }
        "list_chapters" => Ok(serde_json::to_value(book.list_chapters()?).unwrap_or_default()),
        "read_chapter" => {
            let id = text_arg(args, "id")?;
            let title = chapter_title(book, id)?;
            Ok(json!({ "id": id, "title": title, "text": book.read_chapter(id)?.text }))
        }
        "search" => {
            let hits = book.search(text_arg(args, "query")?)?;
            Ok(Value::Array(
                hits.into_iter()
                    .take(MAX_HITS)
                    .map(|h| json!({ "id": h.id, "title": h.title, "snippet": h.snippet.replace(['\u{1}', '\u{2}'], "**") }))
                    .collect(),
            ))
        }
        "add_chapter" => {
            let place = after(book, args)?;
            let id = book.create_chapter(text_arg(args, "title")?, place.as_deref())?;
            if let Some(text) = args.get("text").and_then(Value::as_str) {
                let revision = book.read_chapter(&id)?.revision;
                book.save_chapter(&id, limited(text)?, &revision)?;
            }
            Ok(json!({ "id": id }))
        }
        "write_chapter" => {
            let id = text_arg(args, "id")?;
            chapter_title(book, id)?;
            overwrite(book, id, text_arg(args, "text")?)?;
            Ok(json!("Saved. The earlier text is in the chapter's history."))
        }
        "replace_in_chapter" => {
            let id = text_arg(args, "id")?;
            chapter_title(book, id)?;
            let (find, with) = (text_arg(args, "find")?, text_arg(args, "replace")?);
            if find.is_empty() {
                return Err(Error::Invalid("`find` must not be empty".into()));
            }
            let text = book.read_chapter(id)?.text;
            match text.matches(find).count() {
                0 => return Err(Error::Invalid("`find` is not in the chapter. Read the chapter again and copy the words exactly.".into())),
                1 => {}
                n => return Err(Error::Invalid(format!("`find` appears {n} times. Include more of the words around it so it appears once."))),
            }
            overwrite(book, id, &text.replacen(find, with, 1))?;
            Ok(json!("Replaced. The earlier text is in the chapter's history."))
        }
        "rename_chapter" => {
            let id = text_arg(args, "id")?;
            chapter_title(book, id)?;
            book.rename_chapter(id, text_arg(args, "title")?)?;
            Ok(json!("Renamed."))
        }
        "move_chapter" => {
            let id = text_arg(args, "id")?;
            chapter_title(book, id)?;
            let place = match text_arg(args, "after")? {
                "start" => None,
                other => Some(other),
            };
            book.move_chapter(id, place)?;
            Ok(json!("Moved."))
        }
        "list_comments" => {
            let id = args.get("id").and_then(Value::as_str);
            Ok(serde_json::to_value(book.list_comments(id)?).unwrap_or_default())
        }
        "add_comment" => {
            let id = text_arg(args, "id")?;
            let quote = text_arg(args, "quote")?.trim();
            let text = book.read_chapter(id)?.text; // also checks the id
            let at = match text.match_indices(quote).count() {
                0 => return Err(Error::Invalid("`quote` is not in the text. Read it again and copy the words exactly.".into())),
                1 => text.find(quote).unwrap_or(0),
                n => return Err(Error::Invalid(format!("`quote` appears {n} times. Quote more words so it appears once."))),
            };
            let comment = book.add_comment(id, quote, &text[..at], &text[at + quote.len()..], text_arg(args, "comment")?)?;
            Ok(json!({ "id": comment.id }))
        }
        "resolve_comment" => {
            let resolved = args.get("resolved").and_then(Value::as_bool).unwrap_or(true);
            book.resolve_comment(text_arg(args, "comment_id")?, resolved)?;
            Ok(json!(if resolved { "Resolved." } else { "Reopened." }))
        }
        "list_notes" => Ok(Value::Array(book.all_notes()?.into_iter().map(|(id, title, kind)| json!({ "id": id, "title": title, "kind": kind })).collect())),
        "read_note" | "write_note" => {
            let id = text_arg(args, "id")?;
            if !book.is_note(id)? {
                return Err(Error::NotFound(format!("There is no note with id {id}. Use list_notes.")));
            }
            if name == "read_note" {
                return Ok(json!({ "id": id, "text": book.read_chapter(id)?.text }));
            }
            overwrite(book, id, text_arg(args, "text")?)?;
            Ok(json!("Saved. The earlier text is in the note's history."))
        }
        other => Err(Error::Invalid(format!("There is no tool called {other}."))),
    }
}

fn tool_result(text: String, error: bool) -> Value {
    json!({ "content": [{ "type": "text", "text": text }], "isError": error })
}

/// The answer to one request, or none for a notification.
fn handle(book: &Book, message: &Value) -> Option<Value> {
    let id = message.get("id").cloned();
    let method = message.get("method").and_then(Value::as_str).unwrap_or("");
    let reply = |result: Value| id.clone().map(|id| json!({ "jsonrpc": "2.0", "id": id, "result": result }));
    let fail = |code: i32, text: &str| json!({ "jsonrpc": "2.0", "id": id.clone().unwrap_or(Value::Null), "error": { "code": code, "message": text } });
    id.as_ref()?; // notifications, such as notifications/initialized, need no answer
    match method {
        "initialize" => {
            let asked = message["params"]["protocolVersion"].as_str().unwrap_or("");
            let version = VERSIONS.iter().find(|v| **v == asked).unwrap_or(&VERSIONS[0]);
            reply(json!({
                "protocolVersion": version,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "lekhani", "version": env!("CARGO_PKG_VERSION") },
                "instructions": "Tools for one book in Lekhani. Call list_chapters first. Chapter text is Markdown without a title heading. Make small edits with replace_in_chapter. Nothing can be deleted, and the earlier text is kept in the chapter's history.",
            }))
        }
        "ping" => reply(json!({})),
        "tools/list" => reply(json!({ "tools": tools() })),
        "tools/call" => {
            let name = message["params"]["name"].as_str().unwrap_or("");
            let args = message["params"].get("arguments").cloned().unwrap_or_else(|| json!({}));
            // Checked on every call, so turning access off takes effect at once.
            if !book.agent_access() {
                return reply(tool_result(OFF.into(), true));
            }
            let outcome = book.lock().and_then(|_lock| call(book, name, &args));
            reply(match outcome {
                Ok(Value::String(text)) => tool_result(text, false),
                Ok(value) => tool_result(serde_json::to_string_pretty(&value).unwrap_or_default(), false),
                Err(e) => tool_result(e.to_string(), true),
            })
        }
        _ => Some(fail(-32601, "Method not found")),
    }
}

/// Serves one book until the agent closes the input.
pub fn serve(book: &Book, input: impl BufRead, mut output: impl Write) -> std::io::Result<()> {
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let answer = match serde_json::from_str::<Value>(&line) {
            Ok(message) => handle(book, &message),
            Err(_) => Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "Parse error" } })),
        };
        if let Some(answer) = answer {
            writeln!(output, "{answer}")?;
            output.flush()?;
        }
    }
    Ok(())
}

/// What `lekhani --mcp <folder>` runs. Returns the exit code.
pub fn main(folder: &Path) -> i32 {
    let book = match Book::open(folder) {
        Ok(book) => book,
        Err(e) => {
            eprintln!("Lekhani: cannot open the book at {}: {e}", folder.display());
            return 1;
        }
    };
    match serve(&book, std::io::stdin().lock(), std::io::stdout().lock()) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("Lekhani: {e}");
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use tempfile::TempDir;

    fn book() -> (TempDir, Book) {
        let dir = TempDir::new().unwrap();
        let book = Book::create(&dir.path().join("MyBook"), "My Book").unwrap();
        (dir, book)
    }

    fn ask(book: &Book, lines: &[Value]) -> Vec<Value> {
        let input: String = lines.iter().map(|l| format!("{l}\n")).collect();
        let mut out = Vec::new();
        serve(book, Cursor::new(input), &mut out).unwrap();
        String::from_utf8(out).unwrap().lines().map(|l| serde_json::from_str(l).unwrap()).collect()
    }

    fn run(book: &Book, name: &str, args: Value) -> (bool, String) {
        let reply = &ask(book, &[json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": name, "arguments": args } })])[0];
        (reply["result"]["isError"] == true, reply["result"]["content"][0]["text"].as_str().unwrap().to_string())
    }

    #[test]
    fn speaks_the_protocol() {
        let (_d, book) = book();
        let replies = ask(
            &book,
            &[
                json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26" } }),
                json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
                json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
                json!({ "jsonrpc": "2.0", "id": 3, "method": "nope" }),
            ],
        );
        assert_eq!(replies.len(), 3); // the notification gets no answer
        assert_eq!(replies[0]["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(replies[0]["result"]["serverInfo"]["name"], "lekhani");
        let names: Vec<_> = replies[1]["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert!(names.contains(&"replace_in_chapter") && !names.iter().any(|n| n.contains("delete") || n.contains("trash")));
        assert_eq!(replies[2]["error"]["code"], -32601);
        let mut out = Vec::new();
        serve(&book, Cursor::new("not json\n"), &mut out).unwrap();
        assert!(String::from_utf8(out).unwrap().contains("-32700"));
    }

    #[test]
    fn does_nothing_until_the_writer_allows_it() {
        let (_d, book) = book();
        let (error, text) = run(&book, "list_chapters", json!({}));
        assert!(error && text.contains("turned off"));
        let (error, _) = run(&book, "add_chapter", json!({ "title": "Sneaky" }));
        assert!(error);
        assert!(book.list_chapters().unwrap().is_empty());
        book.set_agent_access(true).unwrap();
        assert!(!run(&book, "list_chapters", json!({})).0);
        book.set_agent_access(false).unwrap();
        assert!(run(&book, "list_chapters", json!({})).0);
    }

    #[test]
    fn adds_reads_edits_moves_and_renames_with_history() {
        let (_d, book) = book();
        book.set_agent_access(true).unwrap();
        let (_, one) = run(&book, "add_chapter", json!({ "title": "One", "text": "The cat sat. The dog ran." }));
        let one = serde_json::from_str::<Value>(&one).unwrap()["id"].as_str().unwrap().to_string();
        let (_, two) = run(&book, "add_chapter", json!({ "title": "Two" }));
        let two = serde_json::from_str::<Value>(&two).unwrap()["id"].as_str().unwrap().to_string();
        let titles = |b: &Book| b.list_chapters().unwrap().into_iter().map(|c| c.title).collect::<Vec<_>>();
        assert_eq!(titles(&book), ["One", "Two"]); // the second went to the end

        assert!(run(&book, "read_chapter", json!({ "id": one })).1.contains("The cat sat."));
        assert!(!run(&book, "replace_in_chapter", json!({ "id": one, "find": "cat", "replace": "fox" })).0);
        assert_eq!(book.read_chapter(&one).unwrap().text, "The fox sat. The dog ran.");
        // The text before the edit is kept, marked as an agent's.
        let versions = book.list_versions(&one).unwrap();
        assert_eq!(versions[0].source, "beforeAgent");
        assert_eq!(book.read_version(&one, versions[0].id).unwrap(), "The cat sat. The dog ran.");

        let (error, why) = run(&book, "replace_in_chapter", json!({ "id": one, "find": "The", "replace": "A" }));
        assert!(error && why.contains("2 times"));
        assert!(run(&book, "replace_in_chapter", json!({ "id": one, "find": "zebra", "replace": "A" })).0);
        assert!(run(&book, "replace_in_chapter", json!({ "id": one, "find": "", "replace": "A" })).0);

        assert!(!run(&book, "write_chapter", json!({ "id": two, "text": "Fresh." })).0);
        assert!(!run(&book, "rename_chapter", json!({ "id": two, "title": "Second" })).0);
        assert!(!run(&book, "move_chapter", json!({ "id": two, "after": "start" })).0);
        assert_eq!(titles(&book), ["Second", "One"]);
        assert!(run(&book, "read_chapter", json!({ "id": "ffffffffffffffffffffffffffffffff" })).0);
        assert!(run(&book, "read_chapter", json!({ "id": "../book.json" })).0);
        assert!(run(&book, "write_chapter", json!({ "id": two, "text": "x".repeat(MAX_TEXT + 1) })).0);
        assert!(run(&book, "search", json!({ "query": "Fresh" })).1.contains("**Fresh**"));
        assert!(run(&book, "no_such_tool", json!({})).0);
    }

    #[test]
    fn reads_and_writes_notes_but_not_chapters_as_notes() {
        let (_d, book) = book();
        book.set_agent_access(true).unwrap();
        let ann = book.create_note("character", "Ann Lee").unwrap();
        let id = book.create_chapter("One", None).unwrap();
        assert!(run(&book, "list_notes", json!({})).1.contains("Ann Lee"));
        assert!(!run(&book, "write_note", json!({ "id": ann, "text": "Captain." })).0);
        assert!(run(&book, "read_note", json!({ "id": ann })).1.contains("Captain."));
        assert!(!run(&book, "write_note", json!({ "id": "timeline", "text": "1900: it began." })).0);
        assert!(run(&book, "read_note", json!({ "id": id })).0);
        assert!(run(&book, "read_chapter", json!({ "id": ann })).0);
    }

    #[test]
    fn leaves_comments_without_touching_the_text() {
        let (_d, book) = book();
        book.set_agent_access(true).unwrap();
        let id = book.create_chapter("One", None).unwrap();
        let rev = book.read_chapter(&id).unwrap().revision;
        book.save_chapter(&id, "The cat sat. The dog ran. The cat left.", &rev).unwrap();
        let (error, why) = run(&book, "add_comment", json!({ "id": id, "quote": "The cat", "comment": "Which cat?" }));
        assert!(error && why.contains("2 times"));
        assert!(run(&book, "add_comment", json!({ "id": id, "quote": "zebra", "comment": "x" })).0);
        let (error, out) = run(&book, "add_comment", json!({ "id": id, "quote": "dog ran", "comment": "Faster?" }));
        assert!(!error);
        let made = serde_json::from_str::<Value>(&out).unwrap()["id"].as_str().unwrap().to_string();
        assert_eq!(book.read_chapter(&id).unwrap().text, "The cat sat. The dog ran. The cat left."); // unchanged
        let c = &book.list_comments(Some(&id)).unwrap()[0];
        assert_eq!((c.quote.as_str(), c.before.as_str()), ("dog ran", "The cat sat. The "));
        assert!(run(&book, "list_comments", json!({ "id": id })).1.contains("Faster?"));
        assert!(!run(&book, "resolve_comment", json!({ "comment_id": made })).0);
        assert!(book.list_comments(None).unwrap()[0].resolved);
        assert!(run(&book, "resolve_comment", json!({ "comment_id": "nope" })).0);
    }

    #[test]
    fn the_lock_keeps_two_programs_apart() {
        let (_d, book) = book();
        let first = book.lock().unwrap();
        let other = Book::open(Path::new(&book.info().unwrap().path)).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let waiter = std::thread::spawn(move || {
            let _held = other.lock().unwrap();
            tx.send(()).unwrap();
        });
        assert!(rx.recv_timeout(std::time::Duration::from_millis(300)).is_err(), "got the lock while it was held");
        drop(first);
        rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap();
        waiter.join().unwrap();
    }
}
