//! A report a person can paste into an issue: sizes and counts, never file names.
//!
//! It names drives and, when asked to redact, hides the user name and project folder names. It
//! never lists a file or a folder inside a drive, and never reads file contents.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveLine {
    pub root: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub taken_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisLine {
    pub root: String,
    pub finished_at_ms: i64,
    pub categories: Vec<(String, u64)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub version: String,
    pub generated_at_ms: i64,
    pub redacted: bool,
    pub drives: Vec<DriveLine>,
    pub analysis: Option<AnalysisLine>,
    pub audit_records: u64,
    pub audit_intact: bool,
}

/// Replace the user name where it is a folder of the profile (`...\Users\<user>`), and any
/// folder named like a project, with a placeholder. Whole path segments only: a folder called
/// `administration` is not touched by the user name `admin`.
pub fn redact_path(path: &str, user: &str, projects: &[String]) -> String {
    let sep = |c: char| c == '\\' || c == '/';
    let mut out: Vec<String> = Vec::new();
    let mut prev_is_users = false;
    for seg in path.split(sep) {
        let lower = seg.to_lowercase();
        let hide_user = prev_is_users && !user.is_empty() && lower == user.to_lowercase();
        let hide_project = !seg.is_empty() && projects.iter().any(|p| p.to_lowercase() == lower);
        out.push(if hide_user {
            "<user>".to_owned()
        } else if hide_project {
            "<project>".to_owned()
        } else {
            seg.to_owned()
        });
        prev_is_users = lower == "users";
    }
    // Keep the separator the path used.
    let joiner = if path.contains('\\') { "\\" } else { "/" };
    out.join(joiner)
}

impl Report {
    /// Apply redaction to every path in the report.
    pub fn redact(&mut self, user: &str, projects: &[String]) {
        self.redacted = true;
        for d in &mut self.drives {
            d.root = redact_path(&d.root, user, projects);
        }
        if let Some(a) = &mut self.analysis {
            a.root = redact_path(&a.root, user, projects);
        }
    }

    pub fn to_markdown(&self) -> String {
        let gb = |b: u64| format!("{:.1} GB", b as f64 / (1024.0 * 1024.0 * 1024.0));
        let mut s = format!(
            "# Sentinel report\n\nSentinel {}{}\n\n",
            self.version,
            if self.redacted { " (redacted)" } else { "" }
        );
        s.push_str("## Drives\n\n");
        if self.drives.is_empty() {
            s.push_str("No drive readings are saved yet.\n");
        }
        for d in &self.drives {
            s.push_str(&format!(
                "- {}: {} free of {}\n",
                d.root,
                gb(d.free_bytes),
                gb(d.total_bytes)
            ));
        }
        s.push_str("\n## Latest analysis\n\n");
        match &self.analysis {
            None => s.push_str("None yet.\n"),
            Some(a) => {
                s.push_str(&format!("Of {}:\n\n", a.root));
                for (name, bytes) in &a.categories {
                    s.push_str(&format!("- {name}: {}\n", gb(*bytes)));
                }
            }
        }
        s.push_str(&format!(
            "\n## Activity log\n\n{} records, {}.\n",
            self.audit_records,
            if self.audit_intact {
                "chain intact"
            } else {
                "chain BROKEN"
            }
        ));
        s
    }
}
