use std::fmt;

use serde::Serialize;

/// Errors reach the UI as `{ kind, message }`.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
pub enum Error {
    Io(String),
    InvalidBook(String),
    NotFound(String),
    UnsafePath(String),
    /// The file changed on disk since it was read.
    Conflict(String),
    Invalid(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Io(m)
            | Error::InvalidBook(m)
            | Error::NotFound(m)
            | Error::UnsafePath(m)
            | Error::Conflict(m)
            | Error::Invalid(m) => f.write_str(m),
        }
    }
}

impl std::error::Error for Error {}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Io(e.to_string())
    }
}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Error::Io(format!("database: {e}"))
    }
}

pub type Result<T> = std::result::Result<T, Error>;
