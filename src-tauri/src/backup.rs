//! Local backups: zip files in the book's `backups` folder. Unzipping one into an
//! empty folder gives a book that can be opened. Images do not change, so rather
//! than repeat them in every zip, one copy of each is kept in `backups/images`.

use std::collections::hash_map::DefaultHasher;
use std::collections::HashSet;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use chrono::{Local, NaiveDateTime};
use rusqlite::Connection;
use tempfile::{NamedTempFile, TempDir};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use crate::error::{Error, Result};
use crate::files::{inside, revision_of, write_atomic};
use crate::images;

const PREFIX: &str = "backup-";
const STAMP: &str = "%Y%m%d-%H%M%S";
/// This many of the newest backups are always kept...
const RECENT: usize = 10;
/// ...as well as the last one of each of this many days.
const DAYS: usize = 30;
const FOLDERS: [&str; 3] = ["chapters", "notes", "trash"];

impl From<zip::result::ZipError> for Error {
    fn from(e: zip::result::ZipError) -> Self {
        Error::Io(format!("backup: {e}"))
    }
}

/// Everything worth keeping, as (name in the backup, contents).
fn collect(root: &Path) -> Result<Vec<(String, Vec<u8>)>> {
    let mut files = vec![(
        "book.json".to_string(),
        fs::read(inside(root, "", "book.json")?)?,
    )];
    // Absent until the first comment is made.
    if let Ok(bytes) = fs::read(inside(root, "", "comments.json")?) {
        files.push(("comments.json".to_string(), bytes));
    }
    for folder in FOLDERS {
        let mut names = Vec::new();
        for entry in fs::read_dir(inside(root, folder, "")?)? {
            let entry = entry?;
            // Links are not followed, so nothing outside the book is copied.
            if entry.file_type()?.is_file() {
                names.push(entry.file_name().to_string_lossy().into_owned());
            }
        }
        names.sort();
        for name in names {
            let bytes = fs::read(inside(root, folder, &name)?)?;
            files.push((format!("{folder}/{name}"), bytes));
        }
    }
    let history = inside(root, ".app", "history.db")?;
    if history.exists() {
        files.push((".app/history.db".into(), snapshot(&history)?));
    }
    Ok(files)
}

/// Brings `backups/images` up to date. Nothing there is ever deleted: a copy that
/// differs from the book's image is renamed before the new one is written.
fn copy_images(root: &Path, backups: &Path) -> Result<()> {
    let source = inside(root, images::FOLDER, "")?;
    let target = inside(backups, images::FOLDER, "")?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || !entry.file_type()?.is_file() {
            continue;
        }
        let from = inside(root, images::FOLDER, &name)?;
        let to = inside(backups, images::FOLDER, &name)?;
        let new = entry.metadata()?;
        let old = fs::metadata(&to).ok();
        // Spares reading every image each time.
        if old.as_ref().is_some_and(|old| {
            old.len() == new.len() && old.modified().ok() >= new.modified().ok()
        }) {
            continue;
        }
        let bytes = fs::read(from)?;
        fs::create_dir_all(&target)?;
        if old.is_some() {
            let there = fs::read(&to)?;
            if there != bytes {
                let aside = format!("replaced-{}-{name}", revision_of(&there));
                fs::rename(&to, inside(backups, images::FOLDER, &aside)?)?;
            }
        }
        write_atomic(&to, &bytes)?;
    }
    Ok(())
}

/// A consistent copy of the database, or its raw bytes if SQLite cannot read it.
fn snapshot(db: &Path) -> Result<Vec<u8>> {
    let dir = TempDir::new()?;
    let copy = dir.path().join("history.db");
    let copied = Connection::open(db)
        .and_then(|c| c.execute("VACUUM INTO ?1", [copy.to_string_lossy()]));
    Ok(fs::read(if copied.is_ok() { &copy } else { db })?)
}

fn digest(files: &[(String, Vec<u8>)]) -> String {
    let mut hasher = DefaultHasher::new();
    files.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// Our backups, newest first.
fn existing(folder: &Path) -> Result<Vec<(NaiveDateTime, PathBuf)>> {
    let mut found = Vec::new();
    for entry in fs::read_dir(folder)? {
        let path = entry?.path();
        let stamp = path
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|n| n.strip_prefix(PREFIX)?.strip_suffix(".zip"))
            .and_then(|s| NaiveDateTime::parse_from_str(s, STAMP).ok());
        if let Some(stamp) = stamp {
            found.push((stamp, path));
        }
    }
    found.sort_by_key(|f| std::cmp::Reverse(f.0));
    Ok(found)
}

fn comment(path: &Path) -> Option<String> {
    let archive = ZipArchive::new(fs::File::open(path).ok()?).ok()?;
    Some(String::from_utf8_lossy(archive.comment()).into_owned())
}

/// Backs the book up unless nothing has changed since the newest backup.
/// Returns the path of the backup that now holds the current book.
pub fn back_up(root: &Path) -> Result<PathBuf> {
    back_up_at(root, Local::now().naive_local())
}

fn back_up_at(root: &Path, now: NaiveDateTime) -> Result<PathBuf> {
    let folder = inside(root, "backups", "")?;
    fs::create_dir_all(&folder)?;
    copy_images(root, &folder)?;
    let files = collect(root)?;
    let digest = digest(&files);
    if let Some((_, newest)) = existing(&folder)?.first() {
        if comment(newest).as_deref() == Some(digest.as_str()) {
            return Ok(newest.clone());
        }
    }

    let mut tmp = NamedTempFile::new_in(&folder)?;
    {
        let mut zip = ZipWriter::new(tmp.as_file_mut());
        zip.set_comment(digest)?;
        for (name, bytes) in &files {
            zip.start_file(name.as_str(), SimpleFileOptions::default())?;
            zip.write_all(bytes)?;
        }
        zip.finish()?;
    }
    tmp.as_file().sync_all()?;
    // Never replace an earlier backup, even one made in the same second.
    let mut stamp = now;
    let path = loop {
        let path = folder.join(format!("{PREFIX}{}.zip", stamp.format(STAMP)));
        match tmp.persist_noclobber(&path) {
            Ok(_) => break path,
            Err(e) if e.error.kind() == ErrorKind::AlreadyExists => {
                tmp = e.file;
                stamp += chrono::Duration::seconds(1);
            }
            Err(e) => return Err(e.error.into()),
        }
    };
    prune(&folder)?;
    Ok(path)
}

fn prune(folder: &Path) -> Result<()> {
    let mut days = HashSet::new();
    for (i, (stamp, path)) in existing(folder)?.into_iter().enumerate() {
        let last_of_day = days.len() < DAYS && days.insert(stamp.date());
        if i >= RECENT && !last_of_day {
            fs::remove_file(path)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::book::Book;

    fn at(day: u32, second: u32) -> NaiveDateTime {
        chrono::NaiveDate::from_ymd_opt(2026, 1, 1)
            .unwrap()
            .and_hms_opt(10, 0, 0)
            .unwrap()
            + chrono::Duration::days(day.into())
            + chrono::Duration::seconds(second.into())
    }

    #[test]
    fn a_backup_opens_as_the_same_book() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("book");
        let book = Book::create(&root, "Mine").unwrap();
        let id = book.create_chapter("One", None).unwrap();
        let rev = book.read_chapter(&id).unwrap().revision;
        let rev = book.save_chapter(&id, "first", &rev).unwrap().revision;
        book.save_chapter(&id, "second", &rev).unwrap();

        let zip = back_up_at(&root, at(0, 0)).unwrap();
        // Unchanged: no second copy.
        assert_eq!(back_up_at(&root, at(0, 5)).unwrap(), zip);

        let restored = dir.path().join("restored");
        ZipArchive::new(fs::File::open(&zip).unwrap())
            .unwrap()
            .extract(&restored)
            .unwrap();
        let again = Book::open(&restored).unwrap();
        assert_eq!(again.read_chapter(&id).unwrap().text, "second");
        let version = again.list_versions(&id).unwrap()[0].id;
        assert_eq!(again.read_version(&id, version).unwrap(), "first");
    }

    #[test]
    fn keeps_one_copy_of_each_image() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("book");
        let book = Book::create(&root, "Mine").unwrap();
        let image = root.join("images/a.png");
        fs::write(&image, "one").unwrap();
        let zip = back_up_at(&root, at(0, 0)).unwrap();
        let copy = root.join("backups/images/a.png");
        assert_eq!(fs::read(&copy).unwrap(), b"one");
        let names = ZipArchive::new(fs::File::open(zip).unwrap()).unwrap();
        assert!(names.file_names().all(|n| !n.unwrap().starts_with("images/")));

        // Removed from the book: the copy stays. Changed: both are kept.
        fs::remove_file(&image).unwrap();
        book.rename("Two").unwrap();
        back_up_at(&root, at(0, 1)).unwrap();
        assert!(copy.exists());
        fs::write(&image, "changed").unwrap();
        back_up_at(&root, at(0, 2)).unwrap();
        assert_eq!(fs::read(&copy).unwrap(), b"changed");
        assert_eq!(fs::read_dir(root.join("backups/images")).unwrap().count(), 2);
    }

    #[test]
    fn keeps_recent_and_daily_backups_only() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("book");
        let book = Book::create(&root, "Mine").unwrap();
        fs::write(root.join("backups/mine.zip"), "not ours").unwrap();
        let mut n = 0;
        for day in 0..40 {
            for second in [0, 1] {
                n += 1;
                book.rename(&format!("v{n}")).unwrap();
                back_up_at(&root, at(day, second)).unwrap();
            }
        }
        let kept = existing(&root.join("backups")).unwrap();
        // 10 newest cover 5 days; then one for each of the next 25.
        assert_eq!(kept.len(), 35);
        assert!(root.join("backups/mine.zip").exists());
    }

    #[test]
    fn does_not_replace_a_backup_from_the_same_second() {
        let dir = TempDir::new().unwrap();
        let root = dir.path().join("book");
        let book = Book::create(&root, "Mine").unwrap();
        let first = back_up_at(&root, at(0, 0)).unwrap();
        book.rename("Changed").unwrap();
        assert_ne!(back_up_at(&root, at(0, 0)).unwrap(), first);
        assert!(first.exists());
    }
}
