//! Hold to dictate's own settings, kept in a file beside the models so the key works from launch,
//! before any page has loaded: whether it is on, which key, and what the overlay looks like.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::hold::Shortcut;

/// What shows at the bottom of the screen while the key is held.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Look {
    /// The Dune view: the mound and the words as they are heard.
    #[default]
    Dune,
    /// A small bar with the level and the clock, like a hosted take's.
    Compact,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct HoldSettings {
    pub enabled: bool,
    /// The keys held to talk, as `KeyboardEvent.code` names.
    pub key: Shortcut,
    pub look: Look,
    /// Settings' Local Transcription switch: on, the Mac's own model hears a take; off, the chosen
    /// bot's host does, as the phone's Bubble has it. Unset until first switched, when it reads as
    /// whether a model is chosen — what the Mac app did before the switch existed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_transcription: Option<bool>,
}

pub struct SettingsFile(PathBuf);

impl SettingsFile {
    pub fn new(path: PathBuf) -> Self {
        Self(path)
    }

    /// The settings saved, or the defaults where nothing (or nothing readable) is.
    pub fn read(&self) -> HoldSettings {
        fs::read(&self.0)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    pub fn write(&self, settings: &HoldSettings) -> Result<(), String> {
        write_atomic(
            &self.0,
            &serde_json::to_vec_pretty(settings).map_err(|error| error.to_string())?,
        )
    }
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let part = path.with_extension("part");
    fs::write(&part, bytes).map_err(|error| error.to_string())?;
    fs::rename(part, path).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn off_with_right_option_and_the_dune_by_default() {
        let file = SettingsFile::new(std::env::temp_dir().join("gots-hold-missing/hold.json"));
        assert_eq!(
            file.read(),
            HoldSettings {
                enabled: false,
                key: Shortcut::default(),
                look: Look::Dune,
                local_transcription: None,
            }
        );
    }

    #[test]
    fn keeps_what_it_is_given() {
        let path = std::env::temp_dir().join(format!("gots-hold-{}/hold.json", std::process::id()));
        let file = SettingsFile::new(path.clone());
        let chosen = HoldSettings {
            enabled: true,
            key: Shortcut(vec!["ControlLeft".into(), "Space".into()]),
            look: Look::Compact,
            local_transcription: Some(false),
        };
        file.write(&chosen).unwrap();
        assert_eq!(file.read(), chosen);
        let partial: HoldSettings = serde_json::from_str(r#"{"enabled":true}"#).unwrap();
        assert_eq!(partial.key, Shortcut::default());
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }
}
