//! On-device transcription on the Mac: Cohere Transcribe 2 Nano through llama.cpp's mtmd audio
//! runtime, the same decoder and projector the phone loads. Greedy decoding, CPU-only.

use std::ffi::CString;
use std::num::NonZeroU32;
use std::path::Path;
use std::sync::OnceLock;

use llama_cpp_2::context::LlamaContext;
use llama_cpp_2::context::params::LlamaContextParams;
use llama_cpp_2::llama_backend::LlamaBackend;
use llama_cpp_2::llama_batch::LlamaBatch;
use llama_cpp_2::model::LlamaModel;
use llama_cpp_2::model::params::LlamaModelParams;
use llama_cpp_2::mtmd::{
    MtmdBitmap, MtmdContext, MtmdContextParams, MtmdInputText, mtmd_default_marker,
};
use llama_cpp_2::token::LlamaToken;

use crate::audio;
use crate::catalogue::SPEECH_CONTEXT_SIZE;

pub struct Heard {
    pub text: String,
    pub audio_ms: u64,
    pub elapsed_ms: u64,
    pub backend: &'static str,
}

fn backend() -> Result<&'static LlamaBackend, String> {
    static BACKEND: OnceLock<Result<LlamaBackend, String>> = OnceLock::new();
    BACKEND
        .get_or_init(|| {
            LlamaBackend::builder()
                .with_void_logging(true)
                .init()
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn threads() -> i32 {
    std::thread::available_parallelism()
        .map_or(4, |n| n.get())
        .clamp(2, 8) as i32
}

struct Loaded {
    id: &'static str,
    model: LlamaModel,
    mtmd: MtmdContext,
}

/// Holds the transcription model in memory once loaded.
pub struct Engine {
    loaded: Option<Loaded>,
}

impl Engine {
    pub fn new() -> Self {
        Self { loaded: None }
    }

    pub fn available(&self) -> bool {
        true
    }

    pub fn is_loaded(&self) -> bool {
        self.loaded.is_some()
    }

    pub fn loaded(&self) -> Option<&'static str> {
        self.loaded.as_ref().map(|one| one.id)
    }

    pub fn close(&mut self) {
        self.loaded = None;
    }

    pub fn transcribe(
        &mut self,
        id: &'static str,
        folder: &Path,
        samples: &[f32],
    ) -> Result<Heard, String> {
        let started = std::time::Instant::now();
        self.ensure_loaded(id, folder)?;
        let mut texts = Vec::new();
        for (start, count) in audio::windows(samples.len()) {
            if count < audio::MIN_SAMPLES {
                continue;
            }
            let text = self.window(&samples[start..start + count])?;
            if !text.trim().is_empty() {
                texts.push(text.trim().to_string());
            }
        }
        Ok(Heard {
            text: texts.join(" "),
            audio_ms: (samples.len() * 1000 / audio::RATE) as u64,
            elapsed_ms: started.elapsed().as_millis() as u64,
            backend: "llama.cpp",
        })
    }

    fn ensure_loaded(&mut self, id: &'static str, folder: &Path) -> Result<(), String> {
        if self.loaded.as_ref().is_some_and(|one| one.id != id) {
            self.loaded = None;
        }
        if self.loaded.is_some() {
            return Ok(());
        }
        let model = crate::catalogue::model(id).ok_or("Choose a transcription model first.")?;
        if model.files.len() < 2 {
            return Err("The transcription model is incomplete.".into());
        }
        let decoder = folder.join(model.files[0].name);
        let projector = folder.join(model.files[1].name);
        let params = LlamaModelParams::default().with_n_gpu_layers(0);
        let model = LlamaModel::load_from_file(backend()?, &decoder, &params)
            .map_err(|error| format!("Couldn't load Cohere Transcribe 2 Nano: {error}"))?;
        let mut mtmd_params = MtmdContextParams::default();
        mtmd_params.use_gpu = false;
        mtmd_params.print_timings = false;
        mtmd_params.n_threads = threads();
        mtmd_params.media_marker =
            CString::new(mtmd_default_marker()).map_err(|error| error.to_string())?;
        mtmd_params.image_min_tokens = -1;
        mtmd_params.image_max_tokens = -1;
        let mtmd = MtmdContext::init_from_file(
            projector
                .to_str()
                .ok_or("The projector path is not valid UTF-8.")?,
            &model,
            &mtmd_params,
        )
        .map_err(|error| format!("Couldn't load the audio projector: {error}"))?;
        self.loaded = Some(Loaded { id, model, mtmd });
        Ok(())
    }

    fn window(&mut self, samples: &[f32]) -> Result<String, String> {
        let loaded = self
            .loaded
            .as_mut()
            .ok_or("Choose a transcription model first.")?;
        let prompt = format!(
            "{marker} <|\u{200b}startofcontext|><|\u{200b}startoftranscript|><|\u{200b}pnc|><|\u{200b}verbatim|><|\u{200b}unklang|>",
            marker = mtmd_default_marker()
        )
        .replace('\u{200b}', "");
        let bitmap = MtmdBitmap::from_audio_data(samples).map_err(|error| error.to_string())?;
        let chunks = loaded
            .mtmd
            .tokenize(
                MtmdInputText {
                    text: prompt,
                    add_special: false,
                    parse_special: true,
                },
                &[&bitmap],
            )
            .map_err(|error| error.to_string())?;
        let params = LlamaContextParams::default()
            .with_n_ctx(NonZeroU32::new(SPEECH_CONTEXT_SIZE))
            .with_n_batch(SPEECH_CONTEXT_SIZE)
            .with_n_threads(threads())
            .with_n_threads_batch(threads());
        let mut context = loaded
            .model
            .new_context(backend()?, params)
            .map_err(|error| error.to_string())?;
        let n_batch = SPEECH_CONTEXT_SIZE as i32;
        let mut n_past = chunks
            .eval_chunks(&mut loaded.mtmd, &mut context, 0, 0, n_batch, true)
            .map_err(|error| error.to_string())?;
        let vocab = loaded.model.vocab();
        let mut bytes = Vec::new();
        let mut out = String::new();
        let mut generated = 0;
        while generated < 1024 {
            let next = pick(&context, -1);
            if vocab.is_eog(next) {
                break;
            }
            bytes.clear();
            vocab.token_to_piece_into(next, &mut bytes, false, None);
            if !vocab.is_control(next) {
                out.push_str(&String::from_utf8_lossy(&bytes));
            }
            generated += 1;
            let mut batch = LlamaBatch::new(1, 1);
            batch
                .add(next, n_past, &[0], true)
                .map_err(|error| error.to_string())?;
            context
                .decode(&mut batch)
                .map_err(|error| error.to_string())?;
            n_past += 1;
        }
        Ok(out)
    }
}

fn pick(context: &LlamaContext, at: i32) -> LlamaToken {
    let mut best = 0;
    let logits = context.logits_ith(at);
    for (token, logit) in logits.iter().enumerate() {
        if *logit > logits[best] {
            best = token;
        }
    }
    LlamaToken::new(best as i32)
}
