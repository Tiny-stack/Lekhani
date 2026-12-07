//! Text to speech: asks a speech server to turn text into audio.
//!
//! The page cannot reach the internet itself (its content policy forbids it), so the requests are
//! made here. The server is the writer's own choice, and a server on this computer keeps the text
//! offline. Anything else must use HTTPS.

use std::io::Read;
use std::time::Duration;

use url::{Host, Url};

use crate::error::{Error, Result};

/// A sentence is at most about 300 characters; this leaves room for a long one.
const MAX_TEXT: usize = 2000;
const MAX_AUDIO: u64 = 64 * 1024 * 1024;
const MAX_VOICES: usize = 500;
/// A slow computer can take a while to speak a sentence.
const SPEAK_TIMEOUT: Duration = Duration::from_secs(120);
const VOICES_TIMEOUT: Duration = Duration::from_secs(10);

/// The server's address, which must be HTTPS unless it is on this computer.
pub fn server(address: &str) -> Result<Url> {
    let mut url = Url::parse(address.trim()).map_err(|_| Error::Invalid(format!("“{}” is not a web address.", address.trim())))?;
    let local = match url.host() {
        Some(Host::Domain(name)) => name.eq_ignore_ascii_case("localhost"),
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        None => return Err(Error::Invalid("The address has no host name.".into())),
    };
    match url.scheme() {
        "https" => {}
        "http" if local => {}
        "http" => return Err(Error::Invalid("A server on another computer must use https, so the text is not sent in the open.".into())),
        _ => return Err(Error::Invalid("The address must start with http:// or https://.".into())),
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(Error::Invalid("Do not put a user name or password in the address.".into()));
    }
    url.set_query(None);
    url.set_fragment(None);
    let path = url.path().trim_end_matches('/').to_string();
    url.set_path(&path);
    Ok(url)
}

fn endpoint(base: &Url, name: &str) -> String {
    format!("{}/{name}", base.as_str().trim_end_matches('/'))
}

fn agent(timeout: Duration) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(timeout)
        .redirects(0) // a redirect could send the text somewhere the writer did not choose
        .build()
}

fn unreachable(base: &Url, e: ureq::Error) -> Error {
    match e {
        ureq::Error::Status(code, response) => {
            let detail = response
                .into_string()
                .ok()
                .and_then(|body| serde_json::from_str::<serde_json::Value>(&body).ok())
                .and_then(|v| v.get("detail").and_then(|d| d.as_str().map(str::to_string)))
                .unwrap_or_default();
            Error::Io(format!("The speech server at {base} answered with error {code}. {detail}").trim().to_string())
        }
        ureq::Error::Transport(_) => Error::Io(format!("Cannot reach the speech server at {base}. Is it running?")),
    }
}

/// The voices the server offers: `{"voices": ["a", "b"]}` or `["a", "b"]`.
pub fn voices(address: &str) -> Result<Vec<String>> {
    let base = server(address)?;
    let response = agent(VOICES_TIMEOUT).get(&endpoint(&base, "voices")).call().map_err(|e| unreachable(&base, e))?;
    let value: serde_json::Value = response
        .into_string()
        .ok()
        .and_then(|body| serde_json::from_str(&body).ok())
        .ok_or_else(|| Error::Invalid(format!("{base} did not answer with a list of voices. Is another program using that port?")))?;
    let list = value.get("voices").unwrap_or(&value);
    let voices: Vec<String> = list
        .as_array()
        .ok_or_else(|| Error::Invalid(format!("{base} did not answer with a list of voices.")))?
        .iter()
        .filter_map(|v| v.as_str())
        .take(MAX_VOICES)
        .map(str::to_string)
        .collect();
    if voices.is_empty() {
        return Err(Error::Invalid(format!("{base} offers no voices.")));
    }
    Ok(voices)
}

/// How long a pause to leave between sentences when saving.
pub const SENTENCE_PAUSE_MS: u32 = 350;

/// Speaks every piece of every sentence and writes one WAV file, stopping early if `cancelled`.
/// `progress` is told how many pieces are done. Returns false if it was cancelled or there was no sound.
pub fn save(
    address: &str,
    voice: &str,
    sentences: &[Vec<String>],
    out: impl std::io::Write + std::io::Seek,
    cancelled: &std::sync::atomic::AtomicBool,
    mut progress: impl FnMut(usize),
) -> Result<bool> {
    use std::sync::atomic::Ordering;
    let mut wav = crate::wav::Writer::new(out);
    let mut done = 0;
    for (i, pieces) in sentences.iter().enumerate() {
        if i > 0 {
            wav.silence(SENTENCE_PAUSE_MS)?;
        }
        for piece in pieces {
            if cancelled.load(Ordering::Relaxed) {
                return Ok(false);
            }
            wav.push(&speak(address, voice, piece)?)?;
            done += 1;
            progress(done);
        }
    }
    wav.finish()
}

/// Audio (WAV) of `text` spoken in `voice`.
pub fn speak(address: &str, voice: &str, text: &str) -> Result<Vec<u8>> {
    let base = server(address)?;
    let text = text.trim();
    if text.is_empty() {
        return Err(Error::Invalid("There is nothing to read.".into()));
    }
    if text.chars().count() > MAX_TEXT {
        return Err(Error::Invalid(format!("A piece of text to read can be at most {MAX_TEXT} characters.")));
    }
    let response = agent(SPEAK_TIMEOUT)
        .post(&endpoint(&base, "tts"))
        .set("Content-Type", "application/json")
        .send_string(&serde_json::json!({ "text": text, "voice": voice }).to_string())
        .map_err(|e| unreachable(&base, e))?;
    if !response.content_type().starts_with("audio/") {
        return Err(Error::Invalid(format!("{base} did not return audio. Is another program using that port?")));
    }
    let mut audio = Vec::new();
    response.into_reader().take(MAX_AUDIO + 1).read_to_end(&mut audio)?;
    if audio.len() as u64 > MAX_AUDIO {
        return Err(Error::Invalid("The audio is too large.".into()));
    }
    Ok(audio)
}

/// The GStreamer parts the Linux web view needs to play sound: `autoaudiosink` (in the
/// "autodetect" plugin) and the playback plugin. Without them the web view fails inside its own
/// process and the window stops responding, so reading must not start.
const NEEDED_PLUGINS: [&str; 2] = ["libgstautodetect.so", "libgstplayback.so"];

fn has_plugins(roots: &[std::path::PathBuf]) -> bool {
    fn find(dir: &std::path::Path, name: &str, depth: u32) -> bool {
        let Ok(entries) = std::fs::read_dir(dir) else { return false };
        entries.flatten().any(|e| {
            let path = e.path();
            if path.is_dir() {
                depth > 0 && find(&path, name, depth - 1)
            } else {
                e.file_name().to_string_lossy() == name
            }
        })
    }
    NEEDED_PLUGINS.iter().all(|name| roots.iter().any(|r| find(r, name, 3)))
}

/// Whether sound can be played. Only Linux can lack the parts; elsewhere the system provides them.
pub fn can_play() -> bool {
    if !cfg!(target_os = "linux") {
        return true;
    }
    let mut roots: Vec<std::path::PathBuf> = ["GST_PLUGIN_SYSTEM_PATH_1_0", "GST_PLUGIN_PATH_1_0"]
        .iter()
        .filter_map(std::env::var_os)
        .flat_map(|v| std::env::split_paths(&v).collect::<Vec<_>>())
        .collect();
    // An AppImage carries its own copy under its mount point.
    if let Some(app) = std::env::var_os("APPDIR") {
        roots.push(std::path::PathBuf::from(app).join("usr/lib"));
    }
    roots.extend(
        ["/usr/lib", "/usr/lib64", "/usr/lib/x86_64-linux-gnu", "/usr/lib/aarch64-linux-gnu", "/usr/local/lib"]
            .iter()
            .map(|p| std::path::PathBuf::from(p).join("gstreamer-1.0")),
    );
    has_plugins(&roots)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;

    /// Answers each request in turn with the given (status line, content type, body).
    fn serve(replies: Vec<(&'static str, &'static str, Vec<u8>)>) -> (String, std::thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let handle = std::thread::spawn(move || {
            let mut seen = Vec::new();
            for (status, kind, body) in replies {
                let (mut stream, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut head = String::new();
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line == "\r\n" || line.is_empty() {
                        break;
                    }
                    if let Some(n) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                        length = n.trim().parse().unwrap();
                    }
                    head.push_str(&line);
                }
                let mut sent = vec![0; length];
                reader.read_exact(&mut sent).unwrap();
                seen.push(format!("{}{}", head.lines().next().unwrap(), String::from_utf8_lossy(&sent)));
                write!(stream, "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).unwrap();
                stream.write_all(&body).unwrap();
            }
            seen
        });
        (address, handle)
    }

    #[test]
    fn finds_the_audio_plugins_where_they_are() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = dir.path().join("usr/lib"); // like an AppImage's own folder
        std::fs::create_dir_all(&root).unwrap();
        assert!(!has_plugins(std::slice::from_ref(&root)));
        let deep = root.join("x86_64-linux-gnu/gstreamer-1.0");
        std::fs::create_dir_all(&deep).unwrap();
        std::fs::write(deep.join("libgstautodetect.so"), "").unwrap();
        assert!(!has_plugins(std::slice::from_ref(&root))); // one of the two is not enough
        std::fs::write(deep.join("libgstplayback.so"), "").unwrap();
        assert!(has_plugins(std::slice::from_ref(&root)));
        assert!(!has_plugins(&[]));
    }

    #[test]
    fn only_this_computer_may_use_plain_http() {
        for ok in ["http://127.0.0.1:8000", "http://localhost:8000/", "http://[::1]:8000", "https://tts.example.com/v1", " http://127.0.0.1:8000/ "] {
            assert!(server(ok).is_ok(), "{ok}");
        }
        for bad in ["http://tts.example.com", "http://192.168.1.5:8000", "ftp://127.0.0.1", "file:///etc/passwd", "127.0.0.1:8000", "", "https://user:pw@tts.example.com", "javascript:alert(1)"] {
            assert!(server(bad).is_err(), "{bad}");
        }
        assert_eq!(server("http://127.0.0.1:8000/?a=1#b").unwrap().as_str(), "http://127.0.0.1:8000/");
    }

    #[test]
    fn lists_voices_in_either_shape() {
        let (address, done) = serve(vec![
            ("200 OK", "application/json", br#"{"voices":["af_heart","bm_lewis"]}"#.to_vec()),
            ("200 OK", "application/json", br#"["a"]"#.to_vec()),
            ("200 OK", "application/json", br#"{"voices":[]}"#.to_vec()),
            ("200 OK", "text/html", b"<html>".to_vec()),
        ]);
        assert_eq!(voices(&address).unwrap(), ["af_heart", "bm_lewis"]);
        assert_eq!(voices(&format!("{address}/")).unwrap(), ["a"]);
        assert!(voices(&address).unwrap_err().to_string().contains("no voices"));
        assert!(voices(&address).unwrap_err().to_string().contains("list of voices"));
        assert!(done.join().unwrap()[0].starts_with("GET /voices"));
    }

    #[test]
    fn speaks_and_reports_what_goes_wrong() {
        let (address, done) = serve(vec![
            ("200 OK", "audio/wav", b"RIFFdata".to_vec()),
            ("400 Bad Request", "application/json", br#"{"detail":"Unknown voice 'x'"}"#.to_vec()),
            ("200 OK", "application/json", b"{}".to_vec()),
            ("302 Found", "text/plain", b"moved".to_vec()),
        ]);
        assert_eq!(speak(&address, "af_heart", "  Hello there.  ").unwrap(), b"RIFFdata");
        let wrong = speak(&address, "x", "Hello").unwrap_err().to_string();
        assert!(wrong.contains("400") && wrong.contains("Unknown voice"), "{wrong}");
        assert!(speak(&address, "x", "Hello").unwrap_err().to_string().contains("did not return audio"));
        assert!(speak(&address, "x", "Hello").is_err()); // a redirect is not followed
        let seen = done.join().unwrap();
        assert!(seen[0].starts_with("POST /tts") && seen[0].contains(r#""text":"Hello there.""#) && seen[0].contains(r#""voice":"af_heart""#));
    }

    #[test]
    fn saves_every_piece_into_one_file_and_can_be_cancelled() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let wav = crate::wav::test_wav(1000, &[5, 6]);
        let (address, _done) = serve(vec![("200 OK", "audio/wav", wav.clone()), ("200 OK", "audio/wav", wav.clone()), ("200 OK", "audio/wav", wav)]);
        let sentences = vec![vec!["One a.".to_string(), "One b.".to_string()], vec!["Two.".to_string()]];
        let mut out = std::io::Cursor::new(Vec::new());
        let stop = AtomicBool::new(false);
        let mut seen = Vec::new();
        assert!(save(&address, "v", &sentences, &mut out, &stop, |n| seen.push(n)).unwrap());
        assert_eq!(seen, [1, 2, 3]);
        let bytes = out.into_inner();
        assert_eq!(&bytes[..4], b"RIFF");
        // 3 clips of 2 samples, and one pause of 350 samples between the two sentences
        assert_eq!(u32::from_le_bytes(bytes[40..44].try_into().unwrap()), (3 * 2 + 350) * 2);

        stop.store(true, Ordering::Relaxed);
        assert!(!save(&address, "v", &sentences, std::io::Cursor::new(Vec::new()), &stop, |_| {}).unwrap());
    }

    #[test]
    fn refuses_empty_and_huge_text_and_a_missing_server() {
        assert!(speak("http://127.0.0.1:9", "v", "   ").is_err());
        assert!(speak("http://127.0.0.1:9", "v", &"a".repeat(MAX_TEXT + 1)).unwrap_err().to_string().contains("at most"));
        let down = speak("http://127.0.0.1:9", "v", "Hello").unwrap_err().to_string();
        assert!(down.contains("Cannot reach"), "{down}");
        assert!(voices("http://example.com").unwrap_err().to_string().contains("https"));
    }

    /// Needs a Kokoro server on this computer: `cargo test -- --ignored kokoro`.
    #[test]
    #[ignore]
    fn kokoro_on_this_computer() {
        let address = "http://127.0.0.1:8000";
        let voices = voices(address).unwrap();
        assert!(!voices.is_empty());
        let wav = speak(address, &voices[0], "Hello there.").unwrap();
        assert_eq!(&wav[..4], b"RIFF");
    }

    /// Needs a Kokoro server on this computer; writes `$SAVE_TO` (default: nothing is kept).
    #[test]
    #[ignore]
    fn kokoro_saves_one_wav_file() {
        let path = std::env::var("SAVE_TO").unwrap_or_else(|_| std::env::temp_dir().join("lekhani-test.wav").display().to_string());
        let file = std::io::BufWriter::new(std::fs::File::create(&path).unwrap());
        let sentences = vec![vec!["Hello there.".to_string()], vec!["This is a second sentence.".to_string()]];
        let stop = std::sync::atomic::AtomicBool::new(false);
        assert!(save("http://127.0.0.1:8000", "af_heart", &sentences, file, &stop, |_| {}).unwrap());
    }
}
