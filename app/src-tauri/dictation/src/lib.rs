//! On-device dictation for the Mac app: Cohere Transcribe 2 Nano and Muesli Cleanup through
//! llama.cpp, the same models and rules as the phone, kept in memory only where there is room.

pub mod audio;
pub mod catalogue;
pub mod hold;
pub mod keys;
pub mod overlay;
pub mod room;
pub mod settings;
pub mod smart;
pub mod smart_pass;
pub mod store;
pub mod stt;

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use room::{Memory, SPEECH_WORK_BYTES};

pub use store::{ModelsState, Store};

/// What a finished cleanup answers: the words, and whether the Smart model answered at all — a reply
/// that is the words it was given is cleanup having run, not cleanup having failed.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Cleaned {
    pub text: String,
    pub smart: bool,
}

pub struct Dictation {
    pub store: Store,
    engines: Mutex<Engines>,
    memory: Box<dyn Fn() -> Memory + Send + Sync>,
}

struct Engines {
    stt: stt::Engine,
    smart: smart::Smart,
}

impl Dictation {
    pub fn new(models: PathBuf, total_memory: u64) -> Self {
        Self {
            store: Store::new(models, total_memory),
            engines: Mutex::new(Engines {
                stt: stt::Engine::new(),
                smart: smart::Smart::new(),
            }),
            memory: Box::new(Memory::default),
        }
    }

    /// Asks `memory` how much is free before a model loads beside another.
    pub fn with_memory(mut self, memory: impl Fn() -> Memory + Send + Sync + 'static) -> Self {
        self.memory = Box::new(memory);
        self
    }

    pub fn available(&self) -> bool {
        self.engines.lock().unwrap().stt.available()
    }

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

    fn hear_with(
        &self,
        model: &'static catalogue::Model,
        wav: &[u8],
    ) -> Result<(String, Duration), String> {
        let samples = audio::float_from_wav(wav)?;
        let mut engines = self.engines.lock().unwrap();
        let need = catalogue::total_bytes(model) + SPEECH_WORK_BYTES;
        if !engines.stt.is_loaded()
            && engines.smart.loaded().is_some()
            && !(self.memory)().fits(need)
        {
            engines.smart.close();
        }
        let folder = self.store.dir(model);
        let heard = engines.stt.transcribe(model.id, &folder, &samples)?;
        Ok((heard.text, Duration::from_millis(heard.elapsed_ms)))
    }

    /// Tidies a finished take's words when Smart is chosen and ready; otherwise, or when the model
    /// fails or answers nothing, the words as heard.
    pub fn clean(&self, words: &str) -> Cleaned {
        let heard = Cleaned {
            text: words.to_string(),
            smart: false,
        };
        if words.trim().is_empty() || self.store.cleanup() != "smart" {
            return heard;
        }
        match self.run_smart(words) {
            Ok((Some(text), _)) => Cleaned { text, smart: true },
            Ok((None, _)) => heard,
            Err(error) => {
                eprintln!(
                    "[gots] Smart cleanup failed; the take keeps its heard words: {error}"
                );
                heard
            }
        }
    }

    fn run_smart(&self, words: &str) -> Result<(Option<String>, Duration), String> {
        let model = catalogue::model(catalogue::SMART_ID).unwrap();
        let path = self.store.dir(model).join(model.files[0].name);
        let mut engines = self.engines.lock().unwrap();
        if engines.smart.loaded().is_none() {
            engines.smart.close();
            if !(self.memory)().fits(catalogue::SMART_RESIDENT_BYTES) {
                engines.stt.close();
            }
        }
        engines.smart.clean(&path, words)
    }

    pub fn release(&self) {
        let mut engines = self.engines.lock().unwrap();
        engines.stt.close();
        engines.smart.close();
    }
}
