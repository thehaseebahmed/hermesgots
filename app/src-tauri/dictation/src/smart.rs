//! Smart cleanup on the Mac, as the phone's `LocalSmartEngine.kt` runs it: a take's heard words go
//! through `smart_pass::prepare`, then into the engine Developer picked (a GGUF through llama.cpp) in
//! the turn that model was trained on, greedy and thinking off, and the reply back through
//! `smart_pass::settle`. Each call is a fresh single turn, so one take never sees another's words.
//!
//! Nothing here may cost a take its words: a missing model, a failed load, an empty reply or one that
//! ran away answers `None`, and the caller pastes the words as they were heard.

use std::path::Path;
use std::time::Duration;
#[cfg(feature = "smart")]
use std::time::Instant;

#[cfg(feature = "smart")]
use crate::catalogue::CLEANUP_CONTEXT_SIZE;
use crate::catalogue;
use crate::smart_pass;

/// Muesli's prompt, read from the one file the phone and the prompt bench read. One line ending,
/// because a Windows checkout can hand the file CRLF and the prompt the model sees must be the one
/// the phone sends.
fn instructions() -> String {
    include_str!("../../../android/app/src/main/res/raw/smart_cleanup_prompt_muesli.txt")
        .trim()
        .replace("\r\n", "\n")
}

/// A turn written out in full, no chat template applied: a `prefix` that is the same on every take,
/// which the runtime keeps between takes, and a `body` that carries the words and closes the turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Turn {
    pub prefix: String,
    pub body: String,
}

/// Qwen3.5's closed think block, which its template writes when thinking is off.
const THINK_OFF: &str = "<think>\n\n</think>\n\n";

/// The exact turn the phone sends for `words` (`SmartTurn.kt`, and `phone_turn` in
/// `bench/smart_cleanup/pipeline.py`).
pub fn turn(words: &str) -> Turn {
    let prompt = instructions();
    Turn {
        prefix: format!("<​|im_start|>user\n{prompt}\n\n"),
        body: format!("{words}<​|im_end|>\n<​|im_start|>assistant\n{THINK_OFF}"),
    }
}

/// Whether a reply is fit to type: not empty, and not a run-away several times the take's length,
/// which is a model answering or repeating itself rather than cleaning. Lengths are the phone's, in
/// UTF-16 units.
pub fn fit(reply: &str, words: &str) -> bool {
    let length = |text: &str| text.encode_utf16().count();
    !reply.trim().is_empty() && length(reply) <= length(words) * 3 + 64
}

/// Tidies `words` given a way to ask the model: prepare, ask, settle. `None` where the reply isn't fit
/// to type, so the caller keeps the heard words.
pub fn clean_with(
    words: &str,
    ask: impl FnOnce(&Turn, usize) -> Result<String, String>,
) -> Result<Option<String>, String> {
    if words.trim().is_empty() {
        return Ok(None);
    }
    let shaped = smart_pass::prepare(words);
    let reply = ask(&turn(&shaped.text), catalogue::cleanup_tokens(&shaped.text))?;
    let reply = reply.trim();
    if !fit(reply, &shaped.text) {
        return Ok(None);
    }
    Ok(Some(smart_pass::settle(words, &shaped, reply)))
}

#[cfg(feature = "smart")]
mod engine {
    //! One turn on llama.cpp, as the phone's `smart_complete.h` runs it, with the two things that make
    //! it faster than a plain loop and change no greedy reply: the state after the fixed instructions
    //! is kept from the first take, and tokens that followed the last two the last time they appeared
    //! in the take are read ahead, each kept only where greedy decoding picks it anyway.

    use std::num::NonZeroU32;
    use std::path::Path;
    use std::sync::OnceLock;

    use llama_cpp_2::context::LlamaContext;
    use llama_cpp_2::context::params::LlamaContextParams;
    use llama_cpp_2::context::session::{LlamaStateSeqFlags, SeqState};
    use llama_cpp_2::llama_backend::LlamaBackend;
    use llama_cpp_2::llama_batch::LlamaBatch;
    use llama_cpp_2::model::LlamaModel;
    use llama_cpp_2::model::params::LlamaModelParams;
    use llama_cpp_2::token::LlamaToken;

    use super::{CLEANUP_CONTEXT_SIZE, Turn};

    /// `smart_complete.h`'s LOOKUP_DRAFT, LOOKUP_MATCH and ROLLBACK_STATES.
    const LOOKUP_DRAFT: usize = 3;
    const LOOKUP_MATCH: usize = 2;
    const ROLLBACK_STATES: u32 = LOOKUP_DRAFT as u32 + 1;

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

    /// The fixed instructions as read once: their text, their tokens and the state after them.
    struct Prefix {
        text: String,
        tokens: Vec<LlamaToken>,
        state: SeqState,
    }

    pub struct Loaded {
        model: LlamaModel,
        prefix: Option<Prefix>,
    }

    pub fn load(path: &Path, gpu: bool) -> Result<Loaded, String> {
        let params = LlamaModelParams::default().with_n_gpu_layers(if gpu { 999 } else { 0 });
        LlamaModel::load_from_file(backend()?, path, &params)
            .map(|model| Loaded {
                model,
                prefix: None,
            })
            .map_err(|error| format!("Couldn't load Smart cleanup: {error}"))
    }

    fn threads() -> i32 {
        std::thread::available_parallelism()
            .map_or(4, |n| n.get())
            .clamp(2, 8) as i32
    }

    /// Reads `tokens` from `position`, asking for an answer after every one when `all` is set and after
    /// the last one otherwise.
    fn read(
        context: &mut LlamaContext,
        tokens: &[LlamaToken],
        position: usize,
        all: bool,
    ) -> Result<(), String> {
        let mut batch = LlamaBatch::new(tokens.len(), 1);
        for (at, token) in tokens.iter().enumerate() {
            batch
                .add(
                    *token,
                    (position + at) as i32,
                    &[0],
                    all || at + 1 == tokens.len(),
                )
                .map_err(|error| error.to_string())?;
        }
        context
            .decode(&mut batch)
            .map_err(|error| error.to_string())
    }

    /// The highest-scoring token at output `at`, the first one on a tie: the greedy pick.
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

    /// The tokens that followed the latest earlier occurrence of `history`'s last LOOKUP_MATCH tokens.
    pub(super) fn draft_from<T: Copy + PartialEq>(history: &[T]) -> Vec<T> {
        if history.len() < LOOKUP_MATCH + 1 {
            return Vec::new();
        }
        let tail = &history[history.len() - LOOKUP_MATCH..];
        (0..history.len() - LOOKUP_MATCH)
            .rev()
            .find(|start| &history[*start..start + LOOKUP_MATCH] == tail)
            .map(|start| {
                history[start + LOOKUP_MATCH..]
                    .iter()
                    .copied()
                    .take(LOOKUP_DRAFT)
                    .collect()
            })
            .unwrap_or_default()
    }

    impl Loaded {
        /// The greedy reply to `turn`, at most `max_tokens` long. Where the read-ahead can't run on
        /// this Mac, the plain loop answers instead.
        pub fn complete(&mut self, turn: &Turn, max_tokens: usize) -> Result<String, String> {
            self.run(turn, max_tokens, true).or_else(|error| {
                eprintln!("[gots] Smart cleanup read ahead and failed, trying without: {error}");
                self.prefix = None;
                self.run(turn, max_tokens, false)
            })
        }

        pub(super) fn run(
            &mut self,
            turn: &Turn,
            max_tokens: usize,
            ahead: bool,
        ) -> Result<String, String> {
            let model = &self.model;
            let params = LlamaContextParams::default()
                .with_n_ctx(NonZeroU32::new(CLEANUP_CONTEXT_SIZE))
                .with_n_batch(CLEANUP_CONTEXT_SIZE)
                .with_n_rs_seq(if ahead { ROLLBACK_STATES } else { 0 })
                .with_n_threads(threads())
                .with_n_threads_batch(threads());
            let mut context = model
                .new_context(backend()?, params)
                .map_err(|error| error.to_string())?;
            let vocab = model.vocab();
            let body = vocab.tokenize(turn.body.as_bytes(), false, true);
            let kept = self.prefix.take().filter(|one| one.text == turn.prefix);
            let tokens = match &kept {
                Some(one) => one.tokens.clone(),
                None => vocab.tokenize(turn.prefix.as_bytes(), true, true),
            };
            let asked = tokens.len() + body.len();
            if tokens.is_empty()
                || body.is_empty()
                || asked + max_tokens > CLEANUP_CONTEXT_SIZE as usize
            {
                self.prefix = kept;
                return Err(format!("The take is too long to clean ({asked} tokens)."));
            }
            let kept = kept.filter(|one| context.state_seq_set(&one.state, 0).is_ok());
            self.prefix = match kept {
                Some(one) => Some(one),
                None => {
                    context.clear_kv_cache();
                    read(&mut context, &tokens, 0, false)?;
                    context
                        .state_seq_get(0, LlamaStateSeqFlags::empty())
                        .ok()
                        .map(|state| Prefix {
                            text: turn.prefix.clone(),
                            tokens: tokens.clone(),
                            state,
                        })
                }
            };
            let start = tokens.len();
            read(&mut context, &body, start, false)?;

            // What the read-ahead looks through: the take and the reply, never the instructions.
            let mut history = body;
            let mut bytes = Vec::new();
            let mut written = 0;
            let mut next = pick(&context, -1);
            while written < max_tokens && !vocab.is_eog(next) {
                vocab.token_to_piece_into(next, &mut bytes, false, None);
                written += 1;
                history.push(next);
                if written == max_tokens {
                    break;
                }
                let mut draft = if ahead {
                    draft_from(&history)
                } else {
                    Vec::new()
                };
                draft.truncate(max_tokens - written);
                let position = start + history.len() - 1;
                let batch: Vec<_> = std::iter::once(next).chain(draft.iter().copied()).collect();
                read(&mut context, &batch, position, true)?;
                // Output `n` answers the token after `batch[n]`: a drafted token is kept while it is the
                // one greedy decoding picks there, and the first pick that differs comes next.
                let mut agreed = 0;
                next = pick(&context, 0);
                while agreed < draft.len()
                    && next == draft[agreed]
                    && !vocab.is_eog(next)
                    && written < max_tokens
                {
                    vocab.token_to_piece_into(next, &mut bytes, false, None);
                    written += 1;
                    history.push(next);
                    agreed += 1;
                    next = pick(&context, agreed as i32);
                }
                if agreed < draft.len()
                    && !context
                        .clear_kv_cache_seq(Some(0), Some((position + 1 + agreed) as u32), None)
                        .map_err(|error| error.to_string())?
                {
                    return Err("The tokens read ahead couldn't be taken back.".into());
                }
            }
            Ok(String::from_utf8_lossy(&bytes).into_owned())
        }
    }
}

/// Holds the Smart engine last used, once loaded.
#[derive(Default)]
pub struct Smart {
    #[cfg(feature = "smart")]
    loaded: Option<(&'static str, engine::Loaded)>,
}

impl Smart {
    pub fn new() -> Self {
        Self::default()
    }

    /// The engine in memory, by its id.
    pub fn loaded(&self) -> Option<&'static str> {
        #[cfg(feature = "smart")]
        return self.loaded.as_ref().map(|(id, _)| *id);
        #[cfg(not(feature = "smart"))]
        None
    }

    pub fn close(&mut self) {
        #[cfg(feature = "smart")]
        {
            self.loaded = None;
        }
    }

    /// Tidies `words` with Muesli, whose GGUF is at `path`. A failure closes the engine, so the next
    /// take loads it again rather than reusing one that just failed.
    ///
    /// Answers how long the model read and wrote for beside the words: loading it isn't counted.
    pub fn clean(
        &mut self,
        path: &Path,
        words: &str,
    ) -> Result<(Option<String>, Duration), String> {
        #[cfg(feature = "smart")]
        {
            if self.loaded().is_none() {
                self.close();
                // The GPU first on a Mac; the CPU-only load the phone uses where Metal can't take it.
                let loaded = engine::load(path, cfg!(target_os = "macos"))
                    .or_else(|_| engine::load(path, false))?;
                self.loaded = Some(("muesli", loaded));
            }
            let (_, loaded) = self.loaded.as_mut().unwrap();
            let started = Instant::now();
            let result = clean_with(words, |turn, tokens| loaded.complete(turn, tokens));
            if result.is_err() {
                self.close();
            }
            result.map(|text| (text, started.elapsed()))
        }
        #[cfg(not(feature = "smart"))]
        {
            let _ = (path, words);
            Err("This build has no Smart cleanup.".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn muesli_reads_the_phone_s_turn() {
        let kotlin = include_str!("../../../android/app/src/main/java/dev/hermesgots/SmartTurn.kt")
            .replace("\r\n", "\n");
        let turn = turn("$words");
        assert!(kotlin.contains("im_start|>user"));
        assert!(turn.prefix.starts_with("<\u{200b}|im_start|>user"));
        assert!(turn.body.contains("$words"));
        assert!(turn.body.contains("assistant"));
    }

    #[test]
    fn an_empty_or_run_away_reply_keeps_the_heard_words() {
        let reply = |text: String| clean_with("hello", |_, _| Ok(text)).unwrap();
        assert_eq!(reply("  ".into()), None);
        assert_eq!(reply("hello ".repeat(40)), None);
        assert_eq!(reply("Hello.".into()).as_deref(), Some("Hello."));
    }

    #[test]
    fn the_reply_is_settled_by_the_pass() {
        let cleaned = clean_with("add twenty five dollars", |_, _| {
            Ok("add twenty five dollars".into())
        })
        .unwrap();
        assert_eq!(cleaned.as_deref(), Some("Add twenty five dollars."));
    }

    #[cfg(feature = "smart")]
    #[test]
    fn reads_ahead_what_followed_last_time() {
        assert_eq!(engine::draft_from(&[1, 2, 3, 4, 5, 9, 1, 2]), vec![3, 4, 5]);
        assert_eq!(engine::draft_from(&[1, 2, 7, 1, 2, 8, 1, 2]), vec![8, 1, 2]);
        assert!(engine::draft_from(&[1, 2, 3]).is_empty());
        assert!(engine::draft_from(&[1, 2]).is_empty());
    }
}
