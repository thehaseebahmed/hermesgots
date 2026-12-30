//! The on-device Fluid Speech Pro pipeline, as the phone's `LocalSttEngine.kt` runs it: mel front end,
//! encoder and greedy TDT decoder through LiteRT. The f16 set tries the GPU (Metal on a Mac) first and
//! the CPU after; the mel graph and the decoder always run on the CPU.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use crate::audio;
use crate::catalogue::{self, DECODER, MEL, TOKENIZER};
use crate::litert::{ACCELERATOR_CPU, ACCELERATOR_GPU, Compiled, Environment, Runtime, Signature};
use crate::tdt;
use crate::tokenizer::Tokenizer;

pub struct Heard {
    pub text: String,
    pub audio_ms: u64,
    pub elapsed_ms: u64,
    pub backend: &'static str,
}

struct Loaded {
    id: &'static str,
    backend: &'static str,
    tokenizer: Tokenizer,
    mel: Signature,
    encoder: Signature,
    predict: Signature,
    joint: Signature,
    // The graphs the signatures were opened on, released with them.
    _graphs: Vec<Compiled>,
}

/// Holds the runtime, once loaded, and at most one transcription model.
pub struct Engine {
    /// Where `libLiteRt` and its accelerator libraries are.
    runtime_dir: PathBuf,
    runtime: Option<(Arc<Runtime>, Environment)>,
    loaded: Option<Loaded>,
}

impl Engine {
    pub fn new(runtime_dir: PathBuf) -> Self {
        Self {
            runtime_dir,
            runtime: None,
            loaded: None,
        }
    }

    /// Whether this computer can run the runtime: an Intel Mac carries none, and a Mac older than
    /// macOS 14 refuses to load Google's build of it.
    pub fn available(&mut self) -> bool {
        self.runtime().is_ok()
    }

    fn runtime(&mut self) -> Result<&Environment, String> {
        if self.runtime.is_none() {
            let runtime = Runtime::load(&self.runtime_dir)?;
            let env = Environment::new(&runtime, &self.runtime_dir)?;
            self.runtime = Some((runtime, env));
        }
        Ok(&self.runtime.as_ref().unwrap().1)
    }

    pub fn is_loaded(&self) -> bool {
        self.loaded.is_some()
    }

    /// The model in memory, by its id.
    pub fn loaded(&self) -> Option<&'static str> {
        self.loaded.as_ref().map(|one| one.id)
    }

    /// Releases the model; the runtime stays loaded, since a library can't be unloaded safely.
    pub fn close(&mut self) {
        self.loaded = None;
    }

    /// Hears one recording's words. `folder` holds the model's verified files.
    pub fn transcribe(
        &mut self,
        id: &'static str,
        folder: &Path,
        samples: &[f32],
    ) -> Result<Heard, String> {
        let loaded = self.ensure_loaded(id, folder)?;
        // As the phone counts it: hearing, not loading.
        let started = Instant::now();
        let mut texts = Vec::new();
        for (start, count) in audio::windows(samples.len()) {
            let text = window(loaded, samples, start, count)?;
            if !text.trim().is_empty() {
                texts.push(text);
            }
        }
        Ok(Heard {
            text: texts.join(" "),
            audio_ms: (samples.len() * 1000 / audio::RATE) as u64,
            elapsed_ms: started.elapsed().as_millis() as u64,
            backend: loaded.backend,
        })
    }

    fn ensure_loaded(&mut self, id: &'static str, folder: &Path) -> Result<&mut Loaded, String> {
        if self.loaded.as_ref().is_some_and(|one| one.id != id) {
            self.loaded = None;
        }
        if self.loaded.is_none() {
            let model = catalogue::model(id).ok_or("Choose a transcription model first.")?;
            let env = self.runtime()?.clone();
            let env = &env;
            let tokenizer = Tokenizer::from_json(
                &std::fs::read_to_string(folder.join(TOKENIZER))
                    .map_err(|error| error.to_string())?,
            )?;
            let mut tries: Vec<(i32, &'static str)> = Vec::new();
            if catalogue::is_gpu(model) {
                tries.push((ACCELERATOR_GPU | ACCELERATOR_CPU, "GPU"));
            }
            tries.push((ACCELERATOR_CPU, "CPU"));
            let mut last = String::new();
            let mut tokenizer = Some(tokenizer);
            for (accelerators, backend) in tries {
                match build(env, model, folder, accelerators) {
                    Ok((mel, encoder, predict, joint, graphs)) => {
                        self.loaded = Some(Loaded {
                            id,
                            backend,
                            tokenizer: tokenizer.take().unwrap(),
                            mel,
                            encoder,
                            predict,
                            joint,
                            _graphs: graphs,
                        });
                        break;
                    }
                    Err(error) => last = error,
                }
            }
            if self.loaded.is_none() {
                return Err(format!("Local transcription couldn't start: {last}"));
            }
        }
        Ok(self.loaded.as_mut().unwrap())
    }
}

type Built = (Signature, Signature, Signature, Signature, Vec<Compiled>);

fn build(
    env: &Environment,
    model: &catalogue::Model,
    folder: &Path,
    accelerators: i32,
) -> Result<Built, String> {
    let encoder_file = model.encoder.ok_or("A cleanup model can't transcribe.")?;
    let mel_graph = Compiled::new(env, &folder.join(MEL), ACCELERATOR_CPU)?;
    let mel = mel_graph.signature(
        &["serving_default", ""],
        &["audio", "n_valid"],
        &["features", "mel_mask", "frame_mask"],
    )?;
    let encoder_graph = Compiled::new(env, &folder.join(encoder_file), accelerators)?;
    let encoder = encoder_graph.signature(
        &["serving_default", ""],
        &["features", "mel_mask"],
        &["enc"],
    )?;
    let decoder_graph = Compiled::new(env, &folder.join(DECODER), ACCELERATOR_CPU)?;
    let predict = decoder_graph.signature(
        &["predict"],
        &["token", "h", "c"],
        &["dec_out", "h_out", "c_out"],
    )?;
    let joint = decoder_graph.signature(&["joint"], &["enc_frame", "dec_out"], &["logits"])?;
    Ok((
        mel,
        encoder,
        predict,
        joint,
        vec![mel_graph, encoder_graph, decoder_graph],
    ))
}

fn window(
    loaded: &mut Loaded,
    samples: &[f32],
    start: usize,
    count: usize,
) -> Result<String, String> {
    let padded = audio::pad_window(samples, start, count, audio::BUCKET_SAMPLES);
    loaded.mel.inputs[0].write_f32(&padded)?;
    loaded.mel.inputs[1].write_i32(&[count as i32])?;
    loaded.mel.run()?;
    let features = loaded.mel.outputs[0].read_f32()?;
    let mel_mask = loaded.mel.outputs[1].read_f32()?;
    let frame_mask = loaded.mel.outputs[2].read_f32()?;
    let frames = frame_mask.iter().sum::<f32>().max(0.0) as usize;
    loaded.encoder.inputs[0].write_f32(&features)?;
    loaded.encoder.inputs[1].write_f32(&mel_mask)?;
    loaded.encoder.run()?;
    let enc = loaded.encoder.outputs[0].read_f32()?;
    let held = frames.min(enc.len() / tdt::DIM);
    if held == 0 {
        return Ok(String::new());
    }
    let mut decoder = Decoder {
        predict: &mut loaded.predict,
        joint: &mut loaded.joint,
    };
    let ids = tdt::decode(&enc, held, &mut decoder)?;
    Ok(loaded.tokenizer.decode(&ids))
}

struct Decoder<'a> {
    predict: &'a mut Signature,
    joint: &'a mut Signature,
}

impl tdt::Model for Decoder<'_> {
    fn predict(
        &mut self,
        token: u32,
        h: &mut [f32],
        c: &mut [f32],
        dec_out: &mut [f32],
    ) -> Result<(), String> {
        self.predict.inputs[0].write_i32(&[token as i32])?;
        self.predict.inputs[1].write_f32(h)?;
        self.predict.inputs[2].write_f32(c)?;
        self.predict.run()?;
        self.predict.outputs[0].read_into(dec_out)?;
        self.predict.outputs[1].read_into(h)?;
        self.predict.outputs[2].read_into(c)
    }

    fn joint(&mut self, frame: &[f32], dec_out: &[f32], logits: &mut [f32]) -> Result<(), String> {
        self.joint.inputs[0].write_f32(frame)?;
        self.joint.inputs[1].write_f32(dec_out)?;
        self.joint.run()?;
        let answered = self.joint.outputs[0].floats();
        if answered < logits.len() {
            return Err(format!("The joint answered {answered} logits."));
        }
        self.joint.outputs[0].read_into(logits)
    }
}
