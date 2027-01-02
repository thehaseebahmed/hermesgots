//! The Mac's copy of the model files, as the phone's `LocalModelStore.kt` keeps them: each file is
//! fetched into `<name>.part`, resumed with an HTTP `Range` request after a dropped connection,
//! checked by size and SHA-256, then renamed; a `.verified` mark says the whole set passed. The app
//! carries no model weights.
//!
//! The choices that go with the files — which transcription model, which cleanup — are kept beside
//! them in `choices.json`, so a take started by the hold key needs no page open to know them.

use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::catalogue::{self, Kind, Model};

pub(crate) const VERIFIED: &str = ".verified";
const CHOICES: &str = "choices.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Choices {
    selected: Option<String>,
    cleanup: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    pub id: &'static str,
    pub phase: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// What Settings draws: the shape `LocalModelsState` in `src/lib/local-model.ts` reads.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelsState {
    pub recommended: &'static str,
    pub selected: Option<&'static str>,
    pub models: Vec<ModelStatus>,
    pub cleanup: &'static str,
}

/// What is being fetched, by the folder it lands in: each Smart engine has its own, so one stopped by
/// a switch never touches what is said about the next.
#[derive(Default)]
struct Live {
    progress: HashMap<&'static str, u8>,
    failures: HashMap<&'static str, String>,
    cancelled: HashMap<&'static str, Arc<AtomicBool>>,
    /// Held while a folder is written, so a download asked for again waits for the stopped one.
    writing: HashMap<&'static str, Arc<Mutex<()>>>,
}

pub struct Store {
    root: PathBuf,
    total_memory: u64,
    live: Mutex<Live>,
    choices: Mutex<()>,
}

/// Why a download stopped: a cancel keeps its parts and says nothing; anything else is said.
enum Stop {
    Cancelled,
    Failed(String),
}

impl From<std::io::Error> for Stop {
    fn from(error: std::io::Error) -> Self {
        Stop::Failed(error.to_string())
    }
}

impl Store {
    pub fn new(root: PathBuf, total_memory: u64) -> Self {
        Self {
            root,
            total_memory,
            live: Mutex::default(),
            choices: Mutex::new(()),
        }
    }

    /// A model's row on this Mac.
    fn model(&self, id: &str) -> Option<&'static Model> {
        catalogue::model(id)
    }

    pub fn dir(&self, model: &Model) -> PathBuf {
        self.root.join(model.folder)
    }

    fn read_choices(&self) -> Choices {
        fs::read(self.root.join(CHOICES))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    fn change_choices(&self, change: impl FnOnce(&mut Choices)) -> Result<(), String> {
        let _held = self.choices.lock().unwrap();
        let mut choices = self.read_choices();
        change(&mut choices);
        fs::create_dir_all(&self.root).map_err(|error| error.to_string())?;
        let path = self.root.join(CHOICES);
        let part = self.root.join(format!("{CHOICES}.part"));
        fs::write(&part, serde_json::to_vec(&choices).unwrap())
            .map_err(|error| error.to_string())?;
        fs::rename(part, path).map_err(|error| error.to_string())
    }

    /// Whether every file is present at its stated size and the set was fully verified.
    pub fn is_ready(&self, id: &str) -> bool {
        self.model(id).is_some_and(|model| self.holds(model))
    }

    pub fn holds(&self, model: &Model) -> bool {
        let folder = self.dir(model);
        folder.join(VERIFIED).is_file()
            && model.files.iter().all(|file| {
                fs::metadata(folder.join(file.name))
                    .is_ok_and(|meta| meta.is_file() && meta.len() == file.bytes)
            })
    }

    /// The transcription model chosen and on disk; `None` until one is.
    pub fn selected(&self) -> Option<&'static Model> {
        let saved = self.read_choices().selected?;
        let model = catalogue::model(&saved)?;
        (model.kind == Kind::Speech && self.is_ready(model.id)).then_some(model)
    }

    /// What tidies a take right now: Smart only while chosen and on disk.
    pub fn cleanup(&self) -> &'static str {
        let choices = self.read_choices();
        catalogue::cleanup_mode(
            choices.cleanup.as_deref().unwrap_or("normal"),
            self.is_ready(catalogue::SMART_ID),
        )
    }

    pub fn select(&self, id: &str) -> Result<(), String> {
        let model = catalogue::model(id).ok_or("Unknown transcription model.")?;
        if model.kind != Kind::Speech {
            return Err(format!(
                "{} is a cleanup model, not a transcription model.",
                model.title
            ));
        }
        if !self.is_ready(id) {
            return Err(format!("Download {} first.", model.title));
        }
        self.change_choices(|choices| choices.selected = Some(id.to_string()))
    }

    pub fn set_cleanup(&self, mode: &str) -> Result<(), String> {
        match mode {
            "normal" => {}
            "smart" if !self.is_ready(catalogue::SMART_ID) => {
                return Err("Download Muesli Cleanup 0.8B first.".into());
            }
            "smart" => {}
            _ => return Err("Unknown cleanup mode.".into()),
        }
        self.change_choices(|choices| choices.cleanup = Some(mode.to_string()))
    }

    pub fn status(&self, id: &'static str) -> ModelStatus {
        let folder = self.model(id).map_or(id, |model| model.folder);
        self.said(id, folder, self.is_ready(id))
    }

    /// What is said of the model landing in `folder`, under the name `id`.
    fn said(&self, id: &'static str, folder: &str, ready: bool) -> ModelStatus {
        let live = self.live.lock().unwrap();
        if ready {
            ModelStatus {
                id,
                phase: "ready",
                progress: None,
                error: None,
            }
        } else if let Some(error) = live.failures.get(folder) {
            ModelStatus {
                id,
                phase: "error",
                progress: None,
                error: Some(error.clone()),
            }
        } else if let Some(progress) = live.progress.get(folder) {
            ModelStatus {
                id,
                phase: "downloading",
                progress: Some(*progress),
                error: None,
            }
        } else {
            ModelStatus {
                id,
                phase: "missing",
                progress: None,
                error: None,
            }
        }
    }

    pub fn state(&self) -> ModelsState {
        ModelsState {
            recommended: catalogue::recommended_id(self.total_memory),
            selected: self.selected().map(|model| model.id),
            models: catalogue::MODELS
                .iter()
                .map(|model| self.status(model.id))
                .collect(),
            cleanup: self.cleanup(),
        }
    }

    /// Deletes a model's files, stopping a download still in flight.
    pub fn remove(&self, id: &str) -> Result<(), String> {
        let model = self.model(id).ok_or("Unknown model.")?;
        {
            let mut live = self.live.lock().unwrap();
            if let Some(flag) = live.cancelled.get(model.folder) {
                flag.store(true, Ordering::SeqCst);
            }
            live.progress.remove(model.folder);
            live.failures.remove(model.folder);
        }
        let folder = self.dir(model);
        if folder.exists() {
            fs::remove_dir_all(&folder).map_err(|error| error.to_string())?;
        }
        let choices = self.read_choices();
        if choices.selected.as_deref() == Some(model.id) {
            self.change_choices(|choices| choices.selected = None)?;
        }
        if model.folder == catalogue::SMART_FOLDER
            && choices.cleanup.as_deref() == Some("smart")
        {
            self.change_choices(|choices| choices.cleanup = Some("normal".into()))?;
        }
        Ok(())
    }

    /// Downloads and verifies every file of a model on the caller's thread, calling `progress` with
    /// whole percents. A second call while one runs returns at once.
    pub fn download(&self, id: &str, progress: impl Fn(u8)) -> Result<(), String> {
        let model = self.model(id).ok_or("Unknown model.")?;
        if self.is_ready(id) {
            return Ok(());
        }
        let (cancelled, writing) = {
            let mut live = self.live.lock().unwrap();
            let stopping = live
                .cancelled
                .get(model.folder)
                .is_some_and(|flag| flag.load(Ordering::SeqCst));
            if live.progress.contains_key(model.folder) && !stopping {
                return Ok(());
            }
            live.failures.remove(model.folder);
            live.progress.insert(model.folder, 0);
            let flag = Arc::new(AtomicBool::new(false));
            live.cancelled.insert(model.folder, flag.clone());
            let writing = live.writing.entry(model.folder).or_default().clone();
            (flag, writing)
        };
        let _writing = writing.lock().unwrap_or_else(|held| held.into_inner());
        progress(0);
        let result = self.fetch_all(model, &cancelled, &progress);
        let mut live = self.live.lock().unwrap();
        // A download asked for again after this one was stopped has its own say by now.
        let current = live
            .cancelled
            .get(model.folder)
            .is_some_and(|flag| Arc::ptr_eq(flag, &cancelled));
        if !current {
            return Ok(());
        }
        live.progress.remove(model.folder);
        live.cancelled.remove(model.folder);
        match result {
            Ok(()) => {
                progress(100);
                Ok(())
            }
            Err(Stop::Cancelled) => Ok(()),
            Err(Stop::Failed(error)) => {
                live.failures.insert(model.folder, error.clone());
                Err(error)
            }
        }
    }

    fn report(
        &self,
        folder: &'static str,
        done: u64,
        total: u64,
        cancelled: &AtomicBool,
        progress: &impl Fn(u8),
    ) {
        if cancelled.load(Ordering::SeqCst) {
            return;
        }
        let percent = (done * 100)
            .checked_div(total)
            .map_or(0, |one| one.min(99) as u8);
        let mut live = self.live.lock().unwrap();
        if live.progress.get(folder) != Some(&percent) {
            live.progress.insert(folder, percent);
            drop(live);
            progress(percent);
        }
    }

    fn fetch_all(
        &self,
        model: &'static Model,
        cancelled: &AtomicBool,
        progress: &impl Fn(u8),
    ) -> Result<(), Stop> {
        let folder = self.dir(model);
        fs::create_dir_all(&folder)?;
        let present: Vec<String> = fs::read_dir(&folder)?
            .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
            .filter(|name| name != VERIFIED)
            .collect();
        for stale in catalogue::stale_files(model, present.iter().map(String::as_str)) {
            let _ = fs::remove_file(folder.join(stale));
        }
        let total = catalogue::total_bytes(model);
        let mut completed = 0;
        for file in model.files {
            if cancelled.load(Ordering::SeqCst) {
                return Err(Stop::Cancelled);
            }
            let target = folder.join(file.name);
            if fs::metadata(&target).is_ok_and(|meta| meta.len() == file.bytes)
                && sha256(&target)? == file.sha256
            {
                completed += file.bytes;
                self.report(model.folder, completed, total, cancelled, progress);
                continue;
            }
            let _ = fs::remove_file(&target);
            let part = folder.join(format!("{}.part", file.name));
            self.fetch_with_retries(
                model.folder,
                file,
                &part,
                completed,
                total,
                cancelled,
                progress,
            )?;
            if sha256(&part)? != file.sha256 {
                let _ = fs::remove_file(&part);
                return Err(Stop::Failed(format!(
                    "{} didn't match its checksum.",
                    file.name
                )));
            }
            fs::rename(&part, &target)?;
            completed += file.bytes;
            self.report(model.folder, completed, total, cancelled, progress);
        }
        fs::write(folder.join(VERIFIED), format!("{}\n", model.id))?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn fetch_with_retries(
        &self,
        landing: &'static str,
        file: &catalogue::File,
        part: &Path,
        base: u64,
        total: u64,
        cancelled: &AtomicBool,
        progress: &impl Fn(u8),
    ) -> Result<(), Stop> {
        let mut attempt = 0;
        loop {
            let held = fs::metadata(part).map_or(0, |meta| meta.len());
            if held > file.bytes {
                fs::remove_file(part)?;
                continue;
            }
            if held == file.bytes {
                return Ok(());
            }
            match self.fetch_into(landing, file, part, held, base, total, cancelled, progress) {
                Ok(()) => continue,
                Err(Stop::Cancelled) => return Err(Stop::Cancelled),
                Err(Stop::Failed(error)) => {
                    attempt += 1;
                    if attempt > 6 {
                        return Err(Stop::Failed(format!("The download didn't finish: {error}")));
                    }
                    // A dropped connection keeps its part; the next try resumes from its length.
                    let wait = (1_500u64 << attempt.min(4)).min(30_000);
                    for _ in 0..wait / 250 {
                        if cancelled.load(Ordering::SeqCst) {
                            return Err(Stop::Cancelled);
                        }
                        std::thread::sleep(Duration::from_millis(250));
                    }
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn fetch_into(
        &self,
        landing: &'static str,
        file: &catalogue::File,
        part: &Path,
        held: u64,
        base: u64,
        total: u64,
        cancelled: &AtomicBool,
        progress: &impl Fn(u8),
    ) -> Result<(), Stop> {
        // The system's TLS (Security.framework on a Mac), so no C crypto is built into the app.
        let tls =
            native_tls::TlsConnector::new().map_err(|error| Stop::Failed(error.to_string()))?;
        let agent = ureq::AgentBuilder::new()
            .tls_connector(Arc::new(tls))
            .timeout_connect(Duration::from_secs(20))
            .timeout_read(Duration::from_secs(60))
            .build();
        let mut request = agent.get(&catalogue::url(file));
        if held > 0 {
            request = request.set("Range", &format!("bytes={held}-"));
        }
        let response = match request.call() {
            Ok(response) => response,
            Err(ureq::Error::Status(416, _)) => {
                fs::remove_file(part)?;
                return Ok(());
            }
            Err(ureq::Error::Status(code, _)) if (400..500).contains(&code) && code != 429 => {
                return Err(Stop::Failed(format!("{} answered {code}.", file.name)));
            }
            Err(error) => return Err(Stop::Failed(error.to_string())),
        };
        // A server that ignored the range sends the whole file: start the part again.
        let append = held > 0 && response.status() == 206;
        let mut out = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .append(append)
            .truncate(!append)
            .open(part)?;
        let mut written = if append { held } else { 0 };
        let mut reader = response.into_reader();
        let mut chunk = vec![0u8; 1 << 16];
        loop {
            if cancelled.load(Ordering::SeqCst) {
                return Err(Stop::Cancelled);
            }
            let read = reader.read(&mut chunk)?;
            if read == 0 {
                break;
            }
            written += read as u64;
            if written > file.bytes {
                drop(out);
                fs::remove_file(part)?;
                return Err(Stop::Failed(format!(
                    "{} was longer than expected.",
                    file.name
                )));
            }
            out.write_all(&chunk[..read])?;
            self.report(landing, base + written, total, cancelled, progress);
        }
        out.flush()?;
        if written < file.bytes {
            return Err(Stop::Failed("The connection closed early.".into()));
        }
        Ok(())
    }
}

fn sha256(path: &Path) -> Result<String, Stop> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut chunk = vec![0u8; 1 << 20];
    loop {
        let read = file.read(&mut chunk)?;
        if read == 0 {
            break;
        }
        hasher.update(&chunk[..read]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

