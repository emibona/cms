//! The source text of a label nobody declared, and the labels in a description's JSON form.

use serde_json::Value;

/// The humanized form of a handle: every `_` and `-` becomes a space and the first character is
/// uppercased (`published_at` becomes "Published at", `menu-item` becomes "Menu item").
#[must_use]
pub fn humanize(handle: &str) -> String {
    let spaced = handle.replace(['_', '-'], " ");
    let mut characters = spaced.chars();
    match characters.next() {
        Some(first) => first.to_uppercase().chain(characters).collect(),
        None => String::new(),
    }
}

/// Calls `change` with every label in the JSON form of a description or a part of it: the members
/// `label`, `label_plural`, `help` and `heading`. A field's `default` holds content, not labels.
pub(crate) fn for_each_label(value: &mut Value, change: &mut impl FnMut(&mut Value)) {
    match value {
        Value::Object(object) => {
            for (key, member) in object {
                match key.as_str() {
                    "label" | "label_plural" | "help" | "heading" => change(member),
                    "default" => {}
                    _ => for_each_label(member, change),
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                for_each_label(item, change);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_handle_is_humanized() {
        assert_eq!(humanize("published_at"), "Published at");
        assert_eq!(humanize("menu-item"), "Menu item");
        assert_eq!(humanize("long-read"), "Long read");
        assert_eq!(humanize("kitchen"), "Kitchen");
        assert_eq!(humanize(""), "");
    }
}
