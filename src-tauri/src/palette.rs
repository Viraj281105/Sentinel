//! The colour the window has before the page has painted, so it never flashes the wrong one.
//!
//! The page keeps its look in the webview's own storage, which Rust cannot read, so the page tells
//! Rust the theme it chose (`set_theme_hint`) and Rust keeps that one word in the database. At the
//! next start the window is given the matching background and title-bar theme before it is shown.
//! A person who has never chosen, or whose saved word is unknown, gets what Windows asks for.

use crate::db::Db;

const KEY_THEME: &str = "appearance.theme";

/// The page's canvas colours (`--s-canvas` in `src/index.css`), dark glass and light.
pub(crate) const DARK_BACKGROUND: (u8, u8, u8) = (0x07, 0x0a, 0x12);
pub(crate) const LIGHT_BACKGROUND: (u8, u8, u8) = (0xe9, 0xed, 0xf6);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Palette {
    pub background: (u8, u8, u8),
    pub dark: bool,
}

/// `saved` is "glass", "light" or "system" (anything else counts as "system").
pub(crate) fn startup_palette(saved: Option<&str>, windows_prefers_light: bool) -> Palette {
    let light = match saved {
        Some("glass") => false,
        Some("light") => true,
        _ => windows_prefers_light,
    };
    Palette {
        background: if light {
            LIGHT_BACKGROUND
        } else {
            DARK_BACKGROUND
        },
        dark: !light,
    }
}

/// Whether Windows is set to light app mode. Dark if it cannot be read.
pub(crate) fn windows_prefers_light() -> bool {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(
            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
            KEY_READ,
        )
        .and_then(|k| k.get_value::<u32, _>("AppsUseLightTheme"))
        .is_ok_and(|v| v != 0)
}

pub(crate) fn saved(db: &Db) -> Option<String> {
    db.lock().setting(KEY_THEME).ok().flatten()
}

/// Keep the theme word the page chose. Only the three known words are stored.
pub(crate) fn remember(db: &Db, theme: &str) -> bool {
    if !matches!(theme, "glass" | "light" | "system") {
        return false;
    }
    db.lock().set_setting(KEY_THEME, theme).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_dark_wins_over_windows_light() {
        let p = startup_palette(Some("glass"), true);
        assert!(p.dark && p.background == DARK_BACKGROUND);
    }

    #[test]
    fn saved_light_wins_over_windows_dark() {
        let p = startup_palette(Some("light"), false);
        assert!(!p.dark && p.background == LIGHT_BACKGROUND);
    }

    #[test]
    fn follow_windows_uses_windows_value() {
        assert!(startup_palette(Some("system"), false).dark);
        assert!(!startup_palette(Some("system"), true).dark);
        assert!(
            startup_palette(None, false).dark,
            "never chosen: follow Windows"
        );
    }

    #[test]
    fn unknown_value_follows_windows() {
        assert!(!startup_palette(Some("purple"), true).dark);
        assert!(startup_palette(Some(""), false).dark);
    }

    #[test]
    fn the_colours_are_the_ones_the_stylesheet_paints() {
        let css = include_str!("../../src/index.css");
        let hex = |c: (u8, u8, u8)| format!("#{:02x}{:02x}{:02x}", c.0, c.1, c.2);
        assert!(css.contains(&format!("--s-canvas: {};", hex(DARK_BACKGROUND))));
        assert!(css.contains(&format!("--s-canvas: {};", hex(LIGHT_BACKGROUND))));
    }

    #[test]
    fn only_the_three_words_are_remembered() {
        let db = Db::in_memory();
        assert_eq!(saved(&db), None);
        assert!(!remember(&db, "purple"));
        assert_eq!(saved(&db), None);
        assert!(remember(&db, "light"));
        assert_eq!(saved(&db).as_deref(), Some("light"));
    }
}
