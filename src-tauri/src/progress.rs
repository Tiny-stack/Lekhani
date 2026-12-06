//! Daily word counts, for goals and streaks. Kept in `progress.json` in the book.

use std::collections::BTreeMap;

use chrono::{Duration, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

/// Days kept. A streak longer than this is shown as this long.
const KEEP: usize = 800;
const MOST_WORDS: usize = 100_000_000;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Day {
    /// The book's words when it was first seen that day.
    pub start: usize,
    /// The latest count that day.
    pub end: usize,
}

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct Progress {
    #[serde(default)]
    pub days: BTreeMap<String, Day>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    /// Words added today; never below zero.
    pub today: usize,
    pub streak: u32,
    /// Words still to write to reach the book's target; 0 with no target.
    pub remaining: usize,
    /// Days from today to the deadline, counting today; None with no deadline.
    pub days_left: Option<i64>,
    /// Words a day needed to finish on time; None without both a target and a deadline.
    pub per_day: Option<usize>,
}

pub fn date(text: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .map_err(|_| Error::Invalid(format!("{text:?} is not a date written as 2026-12-31")))
}

impl Progress {
    /// Notes the book's word count for `today`.
    pub fn record(&mut self, today: NaiveDate, total: usize) -> Result<()> {
        if total > MOST_WORDS {
            return Err(Error::Invalid("that word count is not possible".into()));
        }
        let key = today.to_string();
        self.days.entry(key).and_modify(|d| d.end = total).or_insert(Day { start: total, end: total });
        while self.days.len() > KEEP {
            self.days.pop_first();
        }
        Ok(())
    }

    fn written(&self, day: NaiveDate) -> usize {
        self.days.get(&day.to_string()).map_or(0, |d| d.end.saturating_sub(d.start))
    }

    /// Days in a row, up to today, with at least `goal` words written (at least one with no goal).
    /// A day still in progress does not break the streak.
    pub fn streak(&self, today: NaiveDate, goal: usize) -> u32 {
        let met = |day: NaiveDate| self.written(day) >= goal.max(1);
        let mut day = if met(today) { today } else { today - Duration::days(1) };
        let mut count = 0;
        while met(day) && count < KEEP as u32 {
            count += 1;
            day -= Duration::days(1);
        }
        count
    }

    pub fn summary(&self, today: NaiveDate, goal: usize, total: usize, target: usize, deadline: Option<NaiveDate>) -> Summary {
        let remaining = target.saturating_sub(total);
        let days_left = deadline.map(|d| (d - today).num_days() + 1);
        let per_day = match (target > 0, days_left) {
            (true, Some(left)) if left >= 1 => Some(remaining.div_ceil(left as usize)),
            _ => None,
        };
        Summary { today: self.written(today), streak: self.streak(today, goal), remaining, days_left, per_day }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(s: &str) -> NaiveDate {
        date(s).unwrap()
    }

    #[test]
    fn counts_what_was_added_since_the_day_began() {
        let mut p = Progress::default();
        p.record(day("2026-12-06"), 1000).unwrap();
        p.record(day("2026-12-06"), 1400).unwrap();
        assert_eq!(p.summary(day("2026-12-06"), 0, 1400, 0, None).today, 400);
        p.record(day("2026-12-06"), 900).unwrap(); // cut back below where it began
        assert_eq!(p.summary(day("2026-12-06"), 0, 900, 0, None).today, 0);
    }

    #[test]
    fn a_streak_needs_the_goal_each_day_and_survives_a_day_in_progress() {
        let mut p = Progress::default();
        for (d, start, end) in [("2026-12-02", 0, 600), ("2026-12-03", 600, 1300), ("2026-12-04", 1300, 1500)] {
            p.days.insert(d.into(), Day { start, end });
        }
        assert_eq!(p.streak(day("2026-12-04"), 500), 2); // the 4th is short so far; the 3rd and 2nd count
        assert_eq!(p.streak(day("2026-12-04"), 100), 3);
        assert_eq!(p.streak(day("2026-12-05"), 100), 3); // nothing yet today: yesterday still counts
        assert_eq!(p.streak(day("2026-12-06"), 100), 0); // a whole day missed
    }

    #[test]
    fn works_out_the_words_needed_each_day() {
        let p = Progress::default();
        let s = p.summary(day("2026-12-01"), 0, 7000, 10_000, Some(day("2026-12-10")));
        assert_eq!((s.remaining, s.days_left, s.per_day), (3000, Some(10), Some(300)));
        let late = p.summary(day("2026-12-11"), 0, 7000, 10_000, Some(day("2026-12-10")));
        assert_eq!(late.per_day, None);
        assert!(date("12/31/2026").is_err());
    }
}
