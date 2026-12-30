//! On-device dictation for the Mac app: the phone's pipeline, the same models and the same rules,
//! in Rust. `Dictation` is what the shell holds: the model store, the transcription engine and the
//! Smart cleanup engine, both kept in memory only where there is room, as the phone keeps them
//! (ADR 0318).

pub mod apple;
pub mod audio;
pub mod catalogue;
pub mod hold;
pub mod keys;
pub mod litert;
pub mod overlay;
pub mod room;
pub mod settings;
pub mod smart;
pub mod smart_pass;
pub mod store;
pub mod stt;
pub mod tdt;
pub mod tokenizer;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use apple::Apple;
use room::{Memory, SPEECH_WORK_BYTES};

pub use store::{ModelsState, Store};

/// What a finished cleanup answers: the words, and whether the Smart model answered at all — a reply
/// that is the words it was given is cleanup having run, not cleanup having failed.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Cleaned {
    pub text: String,
    pub smart: bool,
}

/// One sample of Developer's Dictation test through one model: the words, whether the model answered,
/// and how long it took once loaded.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Tested {
    pub text: String,
    pub answered: bool,
    pub ms: u64,
}

pub struct Dictation {
    pub store: Store,
    engines: Mutex<Engines>,
    apple: Option<Arc<Apple>>,
    memory: Box<dyn Fn() -> Memory + Send + Sync>,
}

struct Engines {
    stt: stt::Engine,
    smart: smart::Smart,
}

impl Dictation {
    /// `models` is where downloads go; `runtime` is the folder holding `libLiteRt` and its
    /// accelerators (the app bundle's Frameworks).
    pub fn new(models: PathBuf, runtime: PathBuf, total_memory: u64) -> Self {
        Self {
            store: Store::new(models, total_memory),
            engines: Mutex::new(Engines {
                stt: stt::Engine::new(runtime),
                smart: smart::Smart::new(),
            }),
            apple: None,
            memory: Box::new(Memory::default),
        }
    }

    /// Asks `memory` how much is free before a model loads beside another. Without it one model is in
    /// memory at a time.
    pub fn with_memory(mut self, memory: impl Fn() -> Memory + Send + Sync + 'static) -> Self {
        self.memory = Box::new(memory);
        self
    }

    /// Offers Apple Speech too: `helper` is the `gots-speech` program, `scratch` a folder for the
    /// pieces it reads.
    pub fn with_apple(mut self, helper: PathBuf, scratch: PathBuf) -> Self {
        let apple = Arc::new(Apple::new(helper, scratch));
        self.store = self.store.with_apple(apple.clone());
        self.apple = Some(apple);
        self
    }

    /// Whether this computer can run any transcription model at all: Fluid Speech Pro, or Apple's.
    pub fn available(&self) -> bool {
        self.engines.lock().unwrap().stt.available()
            || self.apple.as_ref().is_some_and(|apple| apple.available())
    }

    /// Why a take can't be heard here, or `None` when it can.
    pub fn problem(&self) -> Option<String> {
        if !self.available() {
            return Some("Local transcription isn’t available on this Mac.".into());
        }
        if self.store.selected().is_none() {
            return Some("Choose a transcription model first.".into());
        }
        None
    }

    /// Hears one 16 kHz mono 16-bit WAV.
    pub fn transcribe_wav(&self, wav: &[u8]) -> Result<String, String> {
        let model = self
            .store
            .selected()
            .ok_or("Choose a transcription model first.")?;
        self.hear_with(model, wav).map(|(text, _)| text)
    }

    /// Hears a WAV with `model`, and how long that took once it was loaded.
    fn hear_with(
        &self,
        model: &'static catalogue::Model,
        wav: &[u8],
    ) -> Result<(String, Duration), String> {
        let samples = audio::float_from_wav(wav)?;
        if let Some(apple) = self.apple.as_ref()
            && model.id == catalogue::APPLE_ID
        {
            // Apple's model is macOS's own process, which says nothing of its size: Smart stays on the
            // margin alone.
            let mut engines = self.engines.lock().unwrap();
            if engines.smart.loaded().is_some() && !(self.memory)().fits(SPEECH_WORK_BYTES) {
                engines.smart.close();
            }
            if engines.stt.is_loaded() {
                engines.stt.close();
            }
            drop(engines);
            if samples.len() < audio::MIN_SAMPLES {
                return Ok((String::new(), Duration::ZERO));
            }
            let started = Instant::now();
            return apple.transcribe(wav).map(|text| (text, started.elapsed()));
        }
        if model.id == catalogue::APPLE_ID {
            return Err("Apple Speech hears a take through `transcribe_wav`.".into());
        }
        let mut engines = self.engines.lock().unwrap();
        let need = catalogue::total_bytes(model) + SPEECH_WORK_BYTES;
        if !engines.stt.is_loaded()
            && engines.smart.loaded().is_some()
            && !(self.memory)().fits(need)
        {
            engines.smart.close();
        }
        if let Some(apple) = self.apple.as_ref() {
            apple.release();
        }
        let folder = self.store.dir(model);
        let heard = engines.stt.transcribe(model.id, &folder, &samples)?;
        Ok((heard.text, Duration::from_millis(heard.elapsed_ms)))
    }

    /// Tidies a finished take's words when Smart is switched on, chosen and ready; otherwise, or when
    /// the model fails or answers nothing, the words as heard.
    pub fn clean(&self, words: &str) -> Cleaned {
        let heard = Cleaned {
            text: words.to_string(),
            smart: false,
        };
        if words.trim().is_empty() || self.store.cleanup() != "smart" {
            return heard;
        }
        // Read once: Developer can pick another engine mid-take, and one take's weights and turn have to
        // be the same engine's.
        let chosen = self.store.smart_engine();
        match self.run_smart(chosen, words) {
            Ok((Some(text), _)) => Cleaned { text, smart: true },
            Ok((None, _)) => heard,
            Err(error) => {
                eprintln!("[gots] Smart cleanup failed; the take keeps its heard words: {error}");
                heard
            }
        }
    }

    /// Runs `words` through `chosen`, making room for it first.
    fn run_smart(
        &self,
        chosen: &'static catalogue::SmartEngine,
        words: &str,
    ) -> Result<(Option<String>, Duration), String> {
        let path = self
            .store
            .dir(&chosen.model)
            .join(chosen.model.files[0].name);
        let mut engines = self.engines.lock().unwrap();
        if engines.smart.loaded() != Some(chosen.id) {
            // The engine left behind goes before the room is counted.
            engines.smart.close();
            if !(self.memory)().fits(chosen.resident_bytes) {
                engines.stt.close();
                if let Some(apple) = self.apple.as_ref() {
                    apple.release();
                }
            }
        }
        engines.smart.clean(chosen, &path, words)
    }

    /// Developer › Dictation test: one sample's words through the engine named, whichever one Smart is
    /// on. The choices this Mac dictates with don't change.
    pub fn test_clean(&self, engine: &str, words: &str) -> Result<Tested, String> {
        let chosen = catalogue::SMART_ENGINES
            .iter()
            .find(|one| one.id == engine)
            .ok_or("Unknown Smart model.")?;
        if !self.store.holds(&chosen.model) {
            return Err("Download the model first.".into());
        }
        let (text, took) = self.run_smart(chosen, words)?;
        Ok(Tested {
            answered: text.is_some(),
            text: text.unwrap_or_else(|| words.to_string()),
            ms: took.as_millis() as u64,
        })
    }

    /// Developer › Dictation test: one sample's audio through the transcription model named.
    pub fn test_hear(&self, model: &str, wav: &[u8]) -> Result<Tested, String> {
        let model = catalogue::model(model)
            .filter(|one| one.kind == catalogue::Kind::Speech)
            .ok_or("Unknown transcription model.")?;
        if !self.store.is_ready(model.id) {
            return Err(format!("Download {} first.", model.title));
        }
        let (text, took) = self.hear_with(model, wav)?;
        Ok(Tested {
            text,
            answered: true,
            ms: took.as_millis() as u64,
        })
    }

    /// The test stopped or finished: only the models this Mac dictates with may stay in memory.
    pub fn test_done(&self) {
        self.release_left_engine();
        let selected = self.store.selected().map(|model| model.id);
        let mut engines = self.engines.lock().unwrap();
        if engines.stt.loaded() != selected {
            engines.stt.close();
        }
        if selected != Some(catalogue::APPLE_ID)
            && let Some(apple) = self.apple.as_ref()
        {
            apple.release();
        }
    }

    /// Releases the engine Developer switched away from; a take being tidied finishes with it first.
    pub fn release_left_engine(&self) {
        let mut engines = self.engines.lock().unwrap();
        if engines.smart.loaded() != Some(self.store.smart_engine().id) {
            engines.smart.close();
        }
    }

    /// Releases both models, when the system asks for memory or as the app does when dictation is turned off.
    pub fn release(&self) {
        let mut engines = self.engines.lock().unwrap();
        engines.stt.close();
        engines.smart.close();
        if let Some(apple) = self.apple.as_ref() {
            apple.release();
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn dictation(name: &str, script: &str) -> (Dictation, PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "gots-dictation-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let helper = dir.join("gots-speech");
        std::fs::write(&helper, format!("#!/bin/sh\n{script}")).unwrap();
        std::fs::set_permissions(&helper, std::fs::Permissions::from_mode(0o755)).unwrap();
        let made = Dictation::new(dir.join("models"), dir.join("no-runtime"), 16 << 30)
            .with_apple(helper, dir.join("scratch"));
        (made, dir)
    }

    fn wav(samples: usize) -> Vec<u8> {
        let data = (samples * 2) as u32;
        let mut out = Vec::new();
        out.extend_from_slice(b"RIFF");
        out.extend_from_slice(&(36 + data).to_le_bytes());
        out.extend_from_slice(b"WAVEfmt ");
        out.extend_from_slice(&16u32.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&16_000u32.to_le_bytes());
        out.extend_from_slice(&32_000u32.to_le_bytes());
        out.extend_from_slice(&2u16.to_le_bytes());
        out.extend_from_slice(&16u16.to_le_bytes());
        out.extend_from_slice(b"data");
        out.extend_from_slice(&data.to_le_bytes());
        out.resize(out.len() + samples * 2, 0);
        out
    }

    const READY: &str = r#"case "$1" in
status) echo '{"available":true,"installed":true}' ;;
serve) while read -r line; do echo '{"text":"Hello there."}'; done ;;
esac
"#;

    #[test]
    fn apple_speech_is_listed_chosen_and_heard_without_litert() {
        let _turn = apple::FORKING
            .lock()
            .unwrap_or_else(|held| held.into_inner());
        let (dictation, _) = dictation("apple", READY);
        assert!(
            dictation.available(),
            "Apple's model counts where LiteRT is missing"
        );
        let state = dictation.store.state();
        let apple = state.models.iter().find(|one| one.id == "apple").unwrap();
        assert_eq!(apple.phase, "ready");
        assert_eq!(
            dictation.problem().as_deref(),
            Some("Choose a transcription model first.")
        );
        dictation.store.select("apple").unwrap();
        assert_eq!(dictation.store.state().selected, Some("apple"));
        assert_eq!(dictation.problem(), None);
        assert_eq!(
            dictation.transcribe_wav(&wav(16_000)).unwrap(),
            "Hello there."
        );
        // Too short to hold words, as Fluid Speech Pro's own floor has it.
        assert_eq!(dictation.transcribe_wav(&wav(10)).unwrap(), "");
        assert!(
            dictation.store.remove("apple").is_err(),
            "the system keeps Apple's model"
        );
    }

    #[test]
    fn a_test_names_its_model_and_changes_no_choice() {
        let _turn = apple::FORKING
            .lock()
            .unwrap_or_else(|held| held.into_inner());
        let (dictation, _) = dictation("test", READY);
        let heard = dictation.test_hear("apple", &wav(16_000)).unwrap();
        assert_eq!(heard.text, "Hello there.");
        assert_eq!(dictation.store.state().selected, None);
        assert_eq!(
            dictation.test_hear("lite", &wav(16_000)).unwrap_err(),
            "Download Fluid Speech Pro Lite first."
        );
        assert!(dictation.test_hear("smart", &wav(16_000)).is_err());
        assert!(dictation.test_clean("gone", "hello").is_err());
        assert!(dictation.test_clean("coot", "hello").is_err());
        dictation.test_done();
        assert_eq!(dictation.store.state().smart_engine, "muesli");
    }

    #[test]
    fn apple_speech_is_not_listed_where_the_mac_cannot_run_it() {
        let _turn = apple::FORKING
            .lock()
            .unwrap_or_else(|held| held.into_inner());
        let script =
            "echo '{\"available\":false,\"installed\":false,\"problem\":\"Needs macOS 26.\"}'\n";
        let (dictation, _) = dictation("no-apple", script);
        assert!(
            dictation
                .store
                .state()
                .models
                .iter()
                .all(|one| one.id != "apple")
        );
        assert!(dictation.store.select("apple").is_err());
        assert!(!dictation.available());
    }

    #[test]
    fn apple_speech_is_downloaded_through_the_system() {
        let _turn = apple::FORKING
            .lock()
            .unwrap_or_else(|held| held.into_inner());
        let (dictation, dir) = dictation(
            "install",
            r#"mark="$(dirname "$0")/installed"
case "$1" in
status) if [ -f "$mark" ]; then echo '{"available":true,"installed":true}'; else echo '{"available":true,"installed":false}'; fi ;;
install) echo '{"progress":50}'; touch "$mark"; echo '{"ok":true}' ;;
esac
"#,
        );
        let missing = dictation.store.state();
        let apple = missing.models.iter().find(|one| one.id == "apple").unwrap();
        assert_eq!(apple.phase, "missing");
        assert!(dictation.store.select("apple").is_err());
        dictation.store.download("apple", |_| {}).unwrap();
        assert!(dir.join("installed").is_file());
        dictation.store.select("apple").unwrap();
        assert_eq!(dictation.problem(), None);
    }

    #[test]
    fn switching_away_from_apple_releases_its_helper() {
        let _turn = apple::FORKING
            .lock()
            .unwrap_or_else(|held| held.into_inner());
        let (dictation, dir) = dictation(
            "switch",
            r#"case "$1" in
status) echo '{"available":true,"installed":true}' ;;
serve) echo $$ > "$(dirname "$0")/pid"; while read -r line; do echo '{"text":"Hi."}'; done ;;
esac
"#,
        );
        dictation.store.select("apple").unwrap();
        assert_eq!(dictation.transcribe_wav(&wav(16_000)).unwrap(), "Hi.");
        let pid = std::fs::read_to_string(dir.join("pid")).unwrap();
        let alive = || {
            std::process::Command::new("kill")
                .args(["-0", pid.trim()])
                .status()
                .unwrap()
                .success()
        };
        assert!(alive(), "the helper serves while Apple is chosen");

        // Lite on disk as far as the store can tell; LiteRT itself is missing, so hearing fails.
        let lite = catalogue::model("lite").unwrap();
        let folder = dictation.store.dir(lite);
        std::fs::create_dir_all(&folder).unwrap();
        for file in lite.files {
            std::fs::File::create(folder.join(file.name))
                .unwrap()
                .set_len(file.bytes)
                .unwrap();
        }
        std::fs::write(folder.join(store::VERIFIED), "").unwrap();
        dictation.store.select("lite").unwrap();
        let _ = dictation.transcribe_wav(&wav(16_000));
        assert!(
            !alive(),
            "the Apple helper is still serving while LiteRT is asked to hear"
        );
    }
}
