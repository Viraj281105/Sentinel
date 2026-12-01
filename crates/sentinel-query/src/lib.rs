//! A read-only query over saved analyses, and its strict validation.
//!
//! Query text crosses the IPC boundary, so it is treated as untrusted. It is accepted only if
//! it is exactly one JSON object with known fields, in range, with categories from the fixed
//! vocabulary. Anything else is an error: nothing is repaired, defaulted around, or guessed.

use serde::{Deserialize, Serialize};

const MAX_CATEGORIES: usize = 8;
const MAX_PATH_TEXT: usize = 80;
const MAX_BYTES: u64 = 1 << 50;
const MAX_DAYS: u32 = 36_500;
const DEFAULT_LIMIT: u32 = 20;
const MAX_LIMIT: u32 = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Target {
    Folders,
    Files,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Sort {
    SizeDesc,
    SizeAsc,
    Name,
}

/// A read-only filter over saved analyses.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StructuredQuery {
    pub target: Target,
    /// Category keys from the vocabulary; empty means any.
    pub categories: Vec<String>,
    /// Text the path must contain (case-insensitive).
    pub path_contains: Option<String>,
    pub min_bytes: Option<u64>,
    /// Not changed for at least this many days.
    pub older_than_days: Option<u32>,
    pub sort: Sort,
    pub limit: u32,
}

/// A byte count as a short size, for sentences a person reads: "1.0 MB".
pub fn bytes_text(b: u64) -> String {
    const UNITS: [&str; 6] = ["bytes", "KB", "MB", "GB", "TB", "PB"];
    let (mut v, mut u) = (b as f64, 0);
    while v >= 1024.0 && u < UNITS.len() - 1 {
        v /= 1024.0;
        u += 1;
    }
    if u == 0 {
        format!("{b} bytes")
    } else {
        format!("{v:.1} {}", UNITS[u])
    }
}

/// A vocabulary key as words: `developerDependencies` reads "developer dependencies".
fn words(key: &str) -> String {
    let mut out = String::with_capacity(key.len() + 4);
    for c in key.chars() {
        if c.is_uppercase() {
            out.push(' ');
        }
        out.extend(c.to_lowercase());
    }
    out
}

impl StructuredQuery {
    /// The query in plain words, for showing a person exactly what is being asked.
    pub fn describe(&self) -> String {
        let mut parts = vec![match self.target {
            Target::Folders => "Folders".to_owned(),
            Target::Files => "Files".to_owned(),
        }];
        if !self.categories.is_empty() {
            let named: Vec<String> = self.categories.iter().map(|c| words(c)).collect();
            parts.push(format!("in the categories {}", named.join(", ")));
        }
        if let Some(p) = &self.path_contains {
            parts.push(format!("whose path contains \"{p}\""));
        }
        if let Some(b) = self.min_bytes {
            parts.push(format!("of at least {}", bytes_text(b)));
        }
        if let Some(d) = self.older_than_days {
            parts.push(format!("not changed for {d} days or more"));
        }
        parts.push(
            match self.sort {
                Sort::SizeDesc => "largest first",
                Sort::SizeAsc => "smallest first",
                Sort::Name => "by name",
            }
            .to_owned(),
        );
        parts.push(format!("up to {}", self.limit));
        parts.join(", ")
    }
}

/// What a query may name. Built from the application's own category list.
#[derive(Debug, Clone)]
pub struct QueryVocabulary {
    pub categories: Vec<String>,
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum QueryError {
    #[error("the query was not a single JSON object")]
    NotJson,
    #[error("the query did not match the expected format: {0}")]
    Malformed(String),
    #[error("{0} is not a category Sentinel knows")]
    UnknownCategory(String),
    #[error("{field} is out of range")]
    OutOfRange { field: &'static str },
    #[error("{field} contains characters that are not allowed")]
    BadText { field: &'static str },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Raw {
    target: Target,
    #[serde(default)]
    categories: Vec<String>,
    path_contains: Option<String>,
    min_bytes: Option<u64>,
    older_than_days: Option<u32>,
    sort: Option<Sort>,
    limit: Option<u32>,
}

/// The text must be one JSON object and nothing else.
fn extract_object(query: &str) -> Result<&str, QueryError> {
    let s = query.trim();
    (s.starts_with('{') && s.ends_with('}'))
        .then_some(s)
        .ok_or(QueryError::NotJson)
}

fn clean_text(s: Option<String>, field: &'static str) -> Result<Option<String>, QueryError> {
    let Some(s) = s else { return Ok(None) };
    let s = s.trim();
    if s.is_empty() {
        return Ok(None);
    }
    if s.chars().count() > MAX_PATH_TEXT {
        return Err(QueryError::OutOfRange { field });
    }
    if s.chars().any(char::is_control) {
        return Err(QueryError::BadText { field });
    }
    Ok(Some(s.to_owned()))
}

/// Validate query text against the vocabulary.
pub fn parse_query(query: &str, vocab: &QueryVocabulary) -> Result<StructuredQuery, QueryError> {
    let json = extract_object(query)?;
    let raw: Raw = serde_json::from_str(json).map_err(|e| QueryError::Malformed(e.to_string()))?;

    if raw.categories.len() > MAX_CATEGORIES {
        return Err(QueryError::OutOfRange {
            field: "categories",
        });
    }
    let mut categories = Vec::new();
    for c in &raw.categories {
        let known = vocab
            .categories
            .iter()
            .find(|k| k.eq_ignore_ascii_case(c.trim()))
            .ok_or_else(|| QueryError::UnknownCategory(c.chars().take(40).collect()))?;
        if !categories.contains(known) {
            categories.push(known.clone());
        }
    }
    if raw.min_bytes.is_some_and(|b| b > MAX_BYTES) {
        return Err(QueryError::OutOfRange { field: "minBytes" });
    }
    if raw.older_than_days.is_some_and(|d| d == 0 || d > MAX_DAYS) {
        return Err(QueryError::OutOfRange {
            field: "olderThanDays",
        });
    }
    let limit = match raw.limit {
        None => DEFAULT_LIMIT,
        Some(l) if (1..=MAX_LIMIT).contains(&l) => l,
        Some(_) => return Err(QueryError::OutOfRange { field: "limit" }),
    };
    Ok(StructuredQuery {
        target: raw.target,
        categories,
        path_contains: clean_text(raw.path_contains, "pathContains")?,
        min_bytes: raw.min_bytes,
        older_than_days: raw.older_than_days,
        sort: raw.sort.unwrap_or(Sort::SizeDesc),
        limit,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    fn vocab() -> QueryVocabulary {
        QueryVocabulary {
            categories: vec![
                "developerDependencies".into(),
                "windows".into(),
                "userData".into(),
            ],
        }
    }

    #[test]
    fn accepts_a_complete_valid_query_and_normalizes_categories() {
        let q = parse_query(
            r#"{"target":"folders","categories":["DEVELOPERDEPENDENCIES","windows","windows"],
                "pathContains":"  projects ","minBytes":1073741824,"olderThanDays":90,
                "sort":"sizeAsc","limit":5}"#,
            &vocab(),
        )
        .unwrap();
        assert_eq!(q.target, Target::Folders);
        assert_eq!(
            q.categories,
            ["developerDependencies", "windows"],
            "vocabulary spelling, deduplicated"
        );
        assert_eq!(q.path_contains.as_deref(), Some("projects"));
        assert_eq!(
            (q.min_bytes, q.older_than_days, q.sort, q.limit),
            (Some(1 << 30), Some(90), Sort::SizeAsc, 5)
        );
    }

    #[test]
    fn describes_a_query_in_plain_words() {
        let q = parse_query(
            r#"{"target":"folders","categories":["windows"],"pathContains":"cache","minBytes":1073741824,"olderThanDays":90,"sort":"name","limit":5}"#,
            &vocab(),
        )
        .unwrap();
        assert_eq!(
            q.describe(),
            "Folders, in the categories windows, whose path contains \"cache\", of at least 1.0 GB, not changed for 90 days or more, by name, up to 5"
        );
        let q = parse_query(r#"{"target":"files"}"#, &vocab()).unwrap();
        assert_eq!(q.describe(), "Files, largest first, up to 20");
        // Category keys are read out as words, not as the identifiers the schema uses.
        let q = parse_query(
            r#"{"target":"folders","categories":["developerDependencies","userData"]}"#,
            &vocab(),
        )
        .unwrap();
        assert_eq!(
            q.describe(),
            "Folders, in the categories developer dependencies, user data, largest first, up to 20"
        );
    }

    #[test]
    fn defaults_apply_only_to_fields_that_are_absent() {
        let q = parse_query(r#"{"target":"files"}"#, &vocab()).unwrap();
        assert_eq!((q.sort, q.limit), (Sort::SizeDesc, 20));
        assert!(q.categories.is_empty() && q.path_contains.is_none());
        let q = parse_query(r#"{"target":"files","pathContains":"   "}"#, &vocab()).unwrap();
        assert_eq!(q.path_contains, None);
    }

    #[test]
    fn anything_but_a_single_object_is_refused() {
        for bad in [
            "```json\n{\"target\":\"files\"}\n```",
            "Sure! Here you go: {\"target\":\"files\"}",
            "{\"target\":\"files\"} Hope that helps!",
            "```json\n{\"target\":\"files\"}",
            "[{\"target\":\"files\"}]",
            "",
            "I cannot help with that.",
            "{\"target\":\"files\"}{\"target\":\"folders\"}",
        ] {
            let r = parse_query(bad, &vocab());
            assert!(
                matches!(r, Err(QueryError::NotJson | QueryError::Malformed(_))),
                "{bad:?} must be refused, got {r:?}"
            );
        }
    }

    #[test]
    fn unknown_fields_and_wrong_types_are_refused_not_ignored() {
        for bad in [
            r#"{"target":"files","delete":true}"#,
            r#"{"target":"files","command":"rm -rf"}"#,
            r#"{"target":"everything"}"#,
            r#"{"target":"files","limit":"ten"}"#,
            r#"{"target":"files","minBytes":-5}"#,
            r#"{"categories":["windows"]}"#,
            r#"{"target":"files","sort":"random"}"#,
        ] {
            assert!(
                matches!(parse_query(bad, &vocab()), Err(QueryError::Malformed(_))),
                "{bad}"
            );
        }
    }

    #[test]
    fn ranges_and_the_vocabulary_are_enforced() {
        let e = |j: &str| parse_query(j, &vocab()).unwrap_err();
        assert_eq!(
            e(r#"{"target":"files","limit":0}"#),
            QueryError::OutOfRange { field: "limit" }
        );
        assert_eq!(
            e(r#"{"target":"files","limit":201}"#),
            QueryError::OutOfRange { field: "limit" }
        );
        assert_eq!(
            e(r#"{"target":"files","olderThanDays":0}"#),
            QueryError::OutOfRange {
                field: "olderThanDays"
            }
        );
        assert_eq!(
            e(r#"{"target":"files","olderThanDays":40000}"#),
            QueryError::OutOfRange {
                field: "olderThanDays"
            }
        );
        assert_eq!(
            e(&format!(r#"{{"target":"files","minBytes":{}}}"#, u64::MAX)),
            QueryError::OutOfRange { field: "minBytes" }
        );
        assert_eq!(
            e(r#"{"target":"files","categories":["passwords"]}"#),
            QueryError::UnknownCategory("passwords".into())
        );
        let nine = r#"["windows","windows","windows","windows","windows","windows","windows","windows","windows"]"#;
        assert_eq!(
            e(&format!(r#"{{"target":"files","categories":{nine}}}"#)),
            QueryError::OutOfRange {
                field: "categories"
            }
        );
        let long = "a".repeat(81);
        assert_eq!(
            e(&format!(r#"{{"target":"files","pathContains":"{long}"}}"#)),
            QueryError::OutOfRange {
                field: "pathContains"
            }
        );
        assert_eq!(
            e(r#"{"target":"files","pathContains":"a\u0000b"}"#),
            QueryError::BadText {
                field: "pathContains"
            }
        );
    }
}
