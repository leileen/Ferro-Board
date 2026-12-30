//! The window's text in the system's language or the one chosen in Settings: English, or a language
//! with a table in `l10n/`.
//! Commands, stored names, and the core's messages stay English.

use std::fmt::Display;
use std::sync::atomic::{AtomicUsize, Ordering};

use gtk4::glib;

mod pt_br;
mod uk;
mod vi;

use pt_br::PT_BR;
use uk::UK;
use vi::VI;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Lang {
    English,
    Portuguese,
    Ukrainian,
    Vietnamese,
}

/// Every language as Settings lists it: the code its settings file keeps, and its name in its own words.
pub const LANGUAGES: [(Lang, &str, &str); 4] = [
    (Lang::English, "en", "English"),
    (Lang::Portuguese, "pt_BR", "Português (Brasil)"),
    (Lang::Vietnamese, "vi", "Tiếng Việt"),
    (Lang::Ukrainian, "uk", "Українська"),
];

/// The place in `LANGUAGES` of the one shown; English until `choose`.
static SHOWN: AtomicUsize = AtomicUsize::new(0);

/// Shows the language with this code from now on, or the system's for any other text. Widgets made
/// before keep their text.
pub fn choose(code: &str) {
    let place = LANGUAGES.iter().position(|(_, known, _)| *known == code).unwrap_or_else(|| {
        let system = detect(glib::language_names().iter().map(|name| name.as_str()));
        LANGUAGES.iter().position(|(lang, ..)| *lang == system).unwrap_or(0)
    });
    SHOWN.store(place, Ordering::Relaxed);
}

pub fn lang() -> Lang {
    #[cfg(test)]
    if let Some(lang) = tests::LANG.get() {
        return lang;
    }
    LANGUAGES[SHOWN.load(Ordering::Relaxed)].0
}

/// The first language we have in the user's order of locale names, like `pt_BR.UTF-8`.
fn detect<'a>(names: impl IntoIterator<Item = &'a str>) -> Lang {
    names
        .into_iter()
        .find_map(|name| match name.split(['_', '.', '@']).next() {
            Some("pt") => Some(Lang::Portuguese),
            Some("uk") => Some(Lang::Ukrainian),
            Some("vi") => Some(Lang::Vietnamese),
            Some("en" | "C") => Some(Lang::English),
            _ => None,
        })
        .unwrap_or(Lang::English)
}

/// The text in the current language: `tr!("Cancel")`, or `tr!("Move to {0}", name)` with values.
/// `tr!("Reset" as "status")` reads the entry `Reset|status`, for English that needs two translations.
/// Text missing from any language's table doesn't compile, nor does a wrong number of values.
macro_rules! tr {
    ($text:literal) => {
        $crate::l10n::pick($text, const { $crate::l10n::places($text, 0) })
    };
    ($text:literal as $context:literal) => {
        $crate::l10n::pick($text, const { $crate::l10n::places(concat!($text, "|", $context), 0) })
    };
    ($text:literal, $($value:expr),+) => {
        $crate::l10n::fill(
            $crate::l10n::pick($text, const { $crate::l10n::places($text, [$(stringify!($value)),+].len()) }),
            &[$(&$value),+],
        )
    };
}
pub(crate) use tr;

/// A count with its noun, singular only for 1: `plural!(count, "{0} project", "{0} projects")`. The
/// second text may have several forms in a language's table (see `form`).
macro_rules! plural {
    ($count:expr, $one:literal, $other:literal) => {{
        let count = $count;
        if count == 1 {
            $crate::l10n::tr!($one, count)
        } else {
            let text = $crate::l10n::pick($other, const { $crate::l10n::places($other, 1) });
            $crate::l10n::fill($crate::l10n::form(text, count as u64), &[&count])
        }
    }};
}
pub(crate) use plural;

/// `places` is where the text is in each table, from `places`.
pub fn pick(english: &'static str, places: [usize; 3]) -> &'static str {
    match lang() {
        Lang::English => english,
        Lang::Portuguese => PT_BR[places[0]].1,
        Lang::Vietnamese => VI[places[1]].1,
        Lang::Ukrainian => UK[places[2]].1,
    }
}

/// The form of a counted text for `count`: a table gives one, or Ukrainian's three as
/// "for 1, 21, 31|for 2 to 4, 22 to 24|for the rest".
pub fn form(text: &'static str, count: u64) -> &'static str {
    let place = match (count % 10, count % 100) {
        (_, 11..=14) => 2,
        (1, _) => 0,
        (2..=4, _) => 1,
        _ => 2,
    };
    text.split('|').nth(place).unwrap_or(text)
}

/// Puts `values` in place of `{0}`, `{1}`, and so on. Braces inside a value stay as they are.
pub fn fill(text: &str, values: &[&dyn Display]) -> String {
    let mut parts = text.split('{');
    let mut filled = parts.next().unwrap_or_default().to_string();
    for part in parts {
        let (index, rest) = part.split_once('}').expect("a closed placeholder");
        filled += &values[index.parse::<usize>().expect("a numbered placeholder")].to_string();
        filled += rest;
    }
    filled
}

/// The place of `key` in each table, looked up while compiling.
pub const fn places(key: &str, values: usize) -> [usize; 3] {
    assert!(placeholders(key) == values, "the values don't match the text's placeholders");
    [place(PT_BR, key), place(VI, key), place(UK, key)]
}

const fn place(table: &[(&str, &str)], key: &str) -> usize {
    let mut at = 0;
    while at < table.len() {
        if same(table[at].0, key) {
            return at;
        }
        at += 1;
    }
    panic!("add this text to every table in l10n/");
}

const fn same(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut at = 0;
    while at < a.len() && at < b.len() && a[at] == b[at] {
        at += 1;
    }
    at == a.len() && at == b.len()
}

const fn placeholders(text: &str) -> usize {
    let (text, mut at, mut count) = (text.as_bytes(), 0, 0);
    while at < text.len() {
        count += (text[at] == b'{') as usize;
        at += 1;
    }
    count
}

#[cfg(test)]
pub mod tests {
    use std::cell::Cell;

    use super::*;

    thread_local! {
        /// The language of one test, so tests in other threads keep theirs.
        pub(super) static LANG: Cell<Option<Lang>> = const { Cell::new(None) };
    }

    pub fn in_portuguese<T>(f: impl FnOnce() -> T) -> T {
        shown_in(Lang::Portuguese, f)
    }

    pub fn in_vietnamese<T>(f: impl FnOnce() -> T) -> T {
        shown_in(Lang::Vietnamese, f)
    }

    pub fn in_ukrainian<T>(f: impl FnOnce() -> T) -> T {
        shown_in(Lang::Ukrainian, f)
    }

    fn shown_in<T>(lang: Lang, f: impl FnOnce() -> T) -> T {
        LANG.set(Some(lang));
        let shown = f();
        LANG.set(None);
        shown
    }

    #[test]
    fn the_first_supported_language_wins() {
        let of = |names: &[&str]| detect(names.iter().copied());
        assert_eq!(of(&["pt_BR.UTF-8", "pt_BR", "pt", "C"]), Lang::Portuguese);
        assert_eq!(of(&["pt_PT@euro", "C"]), Lang::Portuguese);
        assert_eq!(of(&["fr_FR", "fr", "pt_BR", "en", "C"]), Lang::Portuguese);
        assert_eq!(of(&["vi_VN.UTF-8", "vi_VN", "vi", "C"]), Lang::Vietnamese);
        assert_eq!(of(&["fr_FR", "vi_VN", "pt_BR", "C"]), Lang::Vietnamese);
        assert_eq!(of(&["uk_UA.UTF-8", "uk_UA", "uk", "C"]), Lang::Ukrainian);
        assert_eq!(of(&["en_US.UTF-8", "en", "pt_BR", "C"]), Lang::English);
        assert_eq!(of(&["C", "pt"]), Lang::English);
        assert_eq!(of(&["de_DE", "ptx"]), Lang::English);
        assert_eq!(of(&[]), Lang::English);
    }

    #[test]
    fn settings_find_every_language_by_its_code() {
        for (at, (lang, code, name)) in LANGUAGES.iter().enumerate() {
            assert_eq!(detect([*code]), *lang, "{name}");
            assert!(LANGUAGES[..at].iter().all(|(other, ..)| other != lang), "{name} is there twice");
        }
    }

    #[test]
    fn text_follows_the_language_and_its_context() {
        assert_eq!(tr!("Cancel"), "Cancel");
        assert_eq!(tr!("Reset" as "status"), "Reset");
        assert_eq!(in_portuguese(|| tr!("Cancel")), "Cancelar");
        assert_eq!(in_portuguese(|| (tr!("Reset"), tr!("Reset" as "status"))), ("Redefinir", "Redefinido"));
        assert_eq!(in_vietnamese(|| tr!("Cancel")), "Hủy");
        assert_eq!(in_vietnamese(|| (tr!("Reset"), tr!("Reset" as "status"))), ("Đặt lại", "Đã đặt lại"));
    }

    #[test]
    fn fill_replaces_each_placeholder_once() {
        assert_eq!(fill("{1} of {0}", &[&"{1}", &2]), "2 of {1}");
        assert_eq!(fill("plain", &[]), "plain");
        assert_eq!(in_portuguese(|| tr!("Delete “{0}”?", "a {0} b")), "Excluir “a {0} b”?");
        assert_eq!(in_vietnamese(|| tr!("Delete “{0}”?", "a {0} b")), "Xóa “a {0} b”?");
    }

    #[test]
    fn counts_pick_the_form_of_each_language() {
        let shown = |count: u32| plural!(count, "{0} work item", "{0} work items");
        assert_eq!([0, 1, 2].map(shown), ["0 work items", "1 work item", "2 work items"]);
        assert_eq!(
            in_portuguese(|| [0, 1, 2].map(shown)),
            ["0 itens de trabalho", "1 item de trabalho", "2 itens de trabalho"]
        );
        // Vietnamese has one form for every count.
        assert_eq!(
            in_vietnamese(|| [0, 1, 2].map(shown)),
            ["0 hạng mục công việc", "1 hạng mục công việc", "2 hạng mục công việc"]
        );
        // Ukrainian has three.
        for (form, counts) in [("елемент", [1, 21, 101]), ("елементи", [2, 34, 102]), ("елементів", [0, 11, 112])]
        {
            for count in counts {
                assert!(in_ukrainian(|| shown(count)).ends_with(&format!(" {form}")), "{count}");
            }
        }
    }

    /// `fill` counts on the same placeholders, and menus trim or keep a closing "…" in every language.
    #[test]
    fn every_translation_keeps_placeholders_and_ellipsis() {
        for table in [PT_BR, VI, UK] {
            for (at, (key, translated)) in table.iter().enumerate() {
                let english = key.split('|').next().unwrap();
                let holes = |text: &str| {
                    let mut found: Vec<char> = text.split('{').skip(1).filter_map(|part| part.chars().next()).collect();
                    found.sort();
                    found
                };
                let values = vec![&"" as &dyn Display; placeholders(english)];
                fill(english, &values);
                for form in translated.split('|') {
                    assert_eq!(holes(english), holes(form), "{key}");
                    fill(form, &values);
                    assert_eq!(english.ends_with('…'), form.ends_with('…'), "{key}");
                    assert!(!form.is_empty(), "{key}");
                }
                assert!(matches!(translated.split('|').count(), 1 | 3), "{key}");
                assert!(table[..at].iter().all(|(other, _)| other != key), "{key} is there twice");
            }
            assert_eq!(table.len(), PT_BR.len(), "a text no other language has");
        }
    }
}
