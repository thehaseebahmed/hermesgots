//! The models Settings › Dictation offers the Mac: the same Fluid Speech Pro sets and the same Smart
//! engines the phone downloads (`LocalSttModels.kt`, `src/lib/local-model.ts`), file for file, with
//! the same checksums. Pure data, so the tests pin the catalogue against the phone's.

pub const SPEECH_REPO: &str = "litert-community/fluid-speech-pro";
pub const REVISION: &str = "main";
pub const SMART_ID: &str = "smart";
/// Apple Speech: macOS's own model, which the system downloads and keeps (`apple.rs`).
pub const APPLE_ID: &str = "apple";
pub const CLEANUP_CONTEXT_SIZE: u32 = 4096;
pub const CLEANUP_MIN_TOKENS: usize = 64;
pub const CLEANUP_MAX_TOKENS: usize = 2048;
pub const TOKENIZER: &str = "tokenizer.json";
pub const DECODER: &str = "fluid_speech_pro_decoder_i8.tflite";
pub const MEL: &str = "fluid_speech_pro_mel_20s.tflite";

/// Under this much memory the Mac is pointed at the CPU set, as a phone is.
pub const LITE_UNDER_BYTES: u64 = 8 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct File {
    pub name: &'static str,
    pub bytes: u64,
    pub sha256: &'static str,
    pub repo: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// Hears the take.
    Speech,
    /// Tidies the words it heard.
    Cleanup,
}

#[derive(Debug, Clone, Copy)]
pub struct Model {
    pub id: &'static str,
    pub kind: Kind,
    pub title: &'static str,
    /// The folder its files live in, under the store's root.
    pub folder: &'static str,
    pub files: &'static [File],
    /// The encoder graph; the f16 one runs on the GPU, the i8 one on the CPU.
    pub encoder: Option<&'static str>,
}

const MEL_FILE: File = File {
    name: MEL,
    bytes: 2_252_068,
    sha256: "7684c1444fd4d1dfd6bf51c33d9548312fd2322ead7bcfd269ee3218f45ba28a",
    repo: SPEECH_REPO,
};
const ENCODER_I8: File = File {
    name: "fluid_speech_pro_encoder_20s_i8.tflite",
    bytes: 640_882_528,
    sha256: "4706e10d44c457ad0135e3ac42f73371cea72aeb9fa4122da36ca664f299adcd",
    repo: SPEECH_REPO,
};
const ENCODER_F16: File = File {
    name: "fluid_speech_pro_encoder_20s_f16.tflite",
    bytes: 1_219_256_704,
    sha256: "b11618955cf618bb2a4f6a04bca1bee88db1af50f881fb76f3816d2f3a3ec3cc",
    repo: SPEECH_REPO,
};
const DECODER_FILE: File = File {
    name: DECODER,
    bytes: 17_866_768,
    sha256: "f33850b82dc81f16978b13158027d1be708129db09115a4300b76cac68f594be",
    repo: SPEECH_REPO,
};
const TOKENIZER_FILE: File = File {
    name: TOKENIZER,
    bytes: 1_159_960,
    sha256: "45a7f44c5e012cfd09e72b333274370ba7785740d27fb1486364e0bb7bbf8b1a",
    repo: SPEECH_REPO,
};
/// A model Smart cleanup can run, picked in Settings › Developer as on the phone: Smart stays one row
/// wherever a reader sees it, and this decides which weights and which prompt format stand behind it.
/// Each keeps its own folder, so switching back to one already downloaded is instant.
#[derive(Debug, Clone, Copy)]
pub struct SmartEngine {
    pub id: &'static str,
    /// Smart's row while this engine stands behind it.
    pub model: Model,
    /// What it holds in memory once loaded and answering: the phone's figure, measured on a host.
    pub resident_bytes: u64,
}

const MB: u64 = 1024 * 1024;

pub const COOT: &str = "coot";
pub const MUESLI: &str = "muesli";
pub const EMBERON: &str = "emberon";
pub const SPEAKOFLOW: &str = "speakoflow";

const fn smart(folder: &'static str, files: &'static [File]) -> Model {
    Model {
        id: SMART_ID,
        kind: Kind::Cleanup,
        title: "Smart",
        folder,
        files,
        encoder: None,
    }
}

/// The phone's `SMART_ENGINES`, in its order. The first is the default.
pub static SMART_ENGINES: [SmartEngine; 4] = [
    SmartEngine {
        id: MUESLI,
        model: smart(
            "smart-muesli",
            &[File {
                name: "qwen35-0.8b-muesli-v12-Q4_K_M.gguf",
                bytes: 529_296_832,
                sha256: "3e3eabc91542e66f672230b7361917f5fa3a1e06ace61e8157c7a34d121abf8a",
                repo: "Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf",
            }],
        ),
        resident_bytes: 1_300 * MB,
    },
    SmartEngine {
        id: COOT,
        // `smart` is where Coot Scribe was before there was a choice, so a Mac that has it keeps it.
        model: smart(
            SMART_ID,
            &[File {
                name: "coot-scribe-0.8b-Q4_K_M.gguf",
                bytes: 534_701_696,
                sha256: "1793963f204f8a48ad712afe02f2ff90e957e010006654800a142cf4a1095175",
                repo: "Coot-AI/coot-scribe-0.8b",
            }],
        ),
        resident_bytes: 1_300 * MB,
    },
    SmartEngine {
        id: EMBERON,
        model: smart(
            "smart-emberon",
            &[File {
                name: "Emberon-2-Q4_K_M.gguf",
                bytes: 199_996_928,
                sha256: "18fead8b8df3808ed47a84cd41a5a0617e3374d1a62dd52e3ba4bfb839810ffd",
                repo: "PromethicLabs/Emberon-2",
            }],
        ),
        resident_bytes: 500 * MB,
    },
    SmartEngine {
        id: SPEAKOFLOW,
        model: smart(
            "smart-speakoflow",
            &[File {
                name: "SpeakoFlow-Mini-0.8B-Q4_K_M.gguf",
                bytes: 541_903_616,
                sha256: "530e0a5d4e9314e3bae2c92aecf3ab39ca48e8cfecac41372058f9fcb742329d",
                repo: "SpeakoFlow/speakoflow-mini",
            }],
        ),
        resident_bytes: 1_300 * MB,
    },
];

/// The engine saved as `id`; the default where none is, or one this build doesn't know.
pub fn smart_engine(id: Option<&str>) -> &'static SmartEngine {
    SMART_ENGINES
        .iter()
        .find(|one| Some(one.id) == id)
        .unwrap_or(&SMART_ENGINES[0])
}

/// The engine an id like `smart:coot` names, whichever engine Smart is on; `None` for any other id.
pub fn engine_of(id: &str) -> Option<&'static SmartEngine> {
    let name = id.strip_prefix(SMART_ID)?.strip_prefix(':')?;
    SMART_ENGINES.iter().find(|one| one.id == name)
}

/// The rows of the Model sheet. Smart's carries the default engine's file; the store swaps in the
/// picked one's (`Store::model`).
pub static MODELS: [Model; 3] = [
    Model {
        id: "full",
        kind: Kind::Speech,
        title: "Fluid Speech Pro",
        folder: "full",
        files: &[MEL_FILE, ENCODER_F16, DECODER_FILE, TOKENIZER_FILE],
        encoder: Some(ENCODER_F16.name),
    },
    Model {
        id: "lite",
        kind: Kind::Speech,
        title: "Fluid Speech Pro Lite",
        folder: "lite",
        files: &[MEL_FILE, ENCODER_I8, DECODER_FILE, TOKENIZER_FILE],
        encoder: Some(ENCODER_I8.name),
    },
    SMART_ENGINES[0].model,
];

/// Apple Speech has no files of ours: the system downloads its model and keeps it. It is not in
/// `MODELS`, which is the phone's catalogue file for file; the store lists it only where it runs.
pub static APPLE: Model = Model {
    id: APPLE_ID,
    kind: Kind::Speech,
    title: "Apple Speech",
    folder: APPLE_ID,
    files: &[],
    encoder: None,
};

pub fn model(id: &str) -> Option<&'static Model> {
    if id == APPLE_ID {
        return Some(&APPLE);
    }
    if let Some(engine) = engine_of(id) {
        return Some(&engine.model);
    }
    MODELS.iter().find(|one| one.id == id)
}

/// The f16 set is the one worth a GPU; the i8 set runs on the CPU.
pub fn is_gpu(model: &Model) -> bool {
    model.id == "full"
}

pub fn recommended_id(total_memory_bytes: u64) -> &'static str {
    if total_memory_bytes > 0 && total_memory_bytes < LITE_UNDER_BYTES {
        "lite"
    } else {
        "full"
    }
}

/// What tidies a local take's words: Smart only while its switch is on, chosen and downloaded.
pub fn cleanup_mode(smart_cleanup: bool, chosen: &str, ready: bool) -> &'static str {
    if smart_cleanup && chosen == "smart" && ready {
        "smart"
    } else {
        "normal"
    }
}

/// The output budget a take of `words` asks the cleanup model for, bounded for the context.
pub fn cleanup_tokens(words: &str) -> usize {
    (words.split_whitespace().count() * 2 + 64).clamp(CLEANUP_MIN_TOKENS, CLEANUP_MAX_TOKENS)
}

pub fn total_bytes(model: &Model) -> u64 {
    model.files.iter().map(|file| file.bytes).sum()
}

/// Files left in a model's folder by an older download that this catalogue no longer names.
pub fn stale_files<'a>(model: &Model, present: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    present
        .into_iter()
        .filter(|name| {
            !model
                .files
                .iter()
                .any(|file| file.name == *name || format!("{}.part", file.name) == *name)
        })
        .map(str::to_string)
        .collect()
}

pub fn url(file: &File) -> String {
    let mut encoded = String::new();
    for byte in file.name.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char)
            }
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    format!(
        "https://huggingface.co/{}/resolve/{REVISION}/{encoded}",
        file.repo
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const KOTLIN: &str =
        include_str!("../../../android/app/src/main/java/dev/hermesgots/LocalSttModels.kt");
    const TYPESCRIPT: &str = include_str!("../../../src/lib/local-model.ts");

    /// The same text with one line ending. A Windows checkout can hand these files CRLF endings, and
    /// the rules below read them line by line, so a rule that only held on Unix was a rule about the
    /// checkout rather than about the catalogue.
    fn lf(text: &str) -> String {
        text.replace("\r\n", "\n")
    }

    fn grouped(bytes: u64) -> String {
        let digits = bytes.to_string();
        let mut out = String::new();
        for (at, digit) in digits.chars().enumerate() {
            if at > 0 && (digits.len() - at).is_multiple_of(3) {
                out.push('_');
            }
            out.push(digit);
        }
        out
    }

    /// The phone's catalogue read as text: a file renamed or re-hashed on one side and not the other
    /// fails here rather than as a checksum error on someone's Mac.
    #[test]
    fn matches_the_phone_catalogue() {
        let smart = SMART_ENGINES.iter().map(|engine| &engine.model);
        for file in MODELS.iter().chain(smart).flat_map(|model| model.files) {
            for wanted in [
                format!("\"{}\"", file.name),
                format!("\"{}\"", file.sha256),
                format!("\"{}\"", file.repo),
                format!("{}L", grouped(file.bytes)),
            ] {
                assert!(
                    KOTLIN.contains(&wanted),
                    "{}: {wanted} is not in LocalSttModels.kt",
                    file.name
                );
            }
        }
    }

    /// The Mac and the phone keep one dictation: the same engines, in the same order, in the same
    /// folders, with the same one standing behind Smart until Developer picks another.
    #[test]
    fn offers_the_phone_s_smart_engines() {
        let kotlin = lf(KOTLIN);
        let typescript = lf(TYPESCRIPT);
        let ids: Vec<String> = SMART_ENGINES
            .iter()
            .map(|engine| engine.id.to_uppercase())
            .collect();
        let listed: Vec<String> = kotlin
            .split("        SmartEngine(\n            ")
            .skip(1)
            .map(|rest| rest.split(',').next().unwrap().to_string())
            .collect();
        assert_eq!(ids, listed);
        assert!(kotlin.contains(&format!("const val DEFAULT_SMART_ENGINE = {}", ids[0])));
        for engine in &SMART_ENGINES {
            assert!(kotlin.contains(&format!(
                "const val {} = \"{}\"",
                engine.id.to_uppercase(),
                engine.id
            )));
            assert!(typescript.contains(&format!("id: \"{}\"", engine.id)));
            assert!(
                engine.model.folder == SMART_ID
                    || kotlin.contains(&format!("\"{}\"", engine.model.folder))
            );
            assert!(kotlin.contains(&format!("{}L * 1024 * 1024", {
                let mb = engine.resident_bytes / MB;
                if mb >= 1000 {
                    grouped(mb)
                } else {
                    mb.to_string()
                }
            })));
        }
        assert_eq!(smart_engine(None).id, MUESLI);
        assert_eq!(smart_engine(Some("gone")).id, MUESLI);
        assert_eq!(smart_engine(Some(COOT)).model.folder, SMART_ID);
    }

    #[test]
    fn a_take_asks_for_a_bounded_budget() {
        assert_eq!(cleanup_tokens("one two"), 68);
        assert_eq!(cleanup_tokens(&"word ".repeat(5000)), CLEANUP_MAX_TOKENS);
    }

    #[test]
    fn only_files_the_catalogue_no_longer_names_are_stale() {
        let lite = model("lite").unwrap();
        let stale = stale_files(
            lite,
            [
                MEL,
                "fluid_speech_pro_encoder_20s_i8.tflite.part",
                "old.tflite",
            ],
        );
        assert_eq!(stale, vec!["old.tflite".to_string()]);
    }

    #[test]
    fn smart_runs_only_when_switched_on_chosen_and_ready() {
        assert_eq!(cleanup_mode(true, "smart", true), "smart");
        assert_eq!(cleanup_mode(false, "smart", true), "normal");
        assert_eq!(cleanup_mode(true, "smart", false), "normal");
    }

    #[test]
    fn a_url_points_at_the_pinned_revision() {
        assert_eq!(
            url(&smart_engine(Some(COOT)).model.files[0]),
            "https://huggingface.co/Coot-AI/coot-scribe-0.8b/resolve/main/coot-scribe-0.8b-Q4_K_M.gguf"
        );
    }
}
