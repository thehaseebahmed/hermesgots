//! The models Settings › Dictation offers the Mac: the same Cohere Transcribe 2 Nano and Muesli
//! Cleanup files the phone downloads (`LocalSttModels.kt`, `src/lib/local-model.ts`), file for file,
//! with the same checksums. Pure data, so the tests pin the catalogue against the phone's.

pub const NANO_REPO: &str = "ggml-org/cohere-transcribe-2.0-nano-GGUF";
pub const SMART_REPO: &str = "Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf";
pub const REVISION: &str = "main";
pub const SMART_ID: &str = "smart";
pub const NANO_ID: &str = "nano";
pub const SMART_FOLDER: &str = "smart-muesli";
pub const CLEANUP_CONTEXT_SIZE: u32 = 4096;
pub const SPEECH_CONTEXT_SIZE: u32 = 4096;
pub const CLEANUP_MIN_TOKENS: usize = 64;
pub const CLEANUP_MAX_TOKENS: usize = 2048;
pub const SMART_RESIDENT_BYTES: u64 = 1_300 * 1024 * 1024;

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
}

const NANO_FILES: [File; 2] = [
    File {
        name: "cohere-transcribe-2.0-nano-Q8_0.gguf",
        bytes: 89_564_544,
        sha256: "f74c2d3aad7fd4d21a35d4f073c52f773174f23f08e45714310defbc5ca711b7",
        repo: NANO_REPO,
    },
    File {
        name: "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf",
        bytes: 383_457_888,
        sha256: "8d63b09ac86cea21f190e35a3e7dabd0a1357499590fa9c7984c6e72c51ef90c",
        repo: NANO_REPO,
    },
];

const MUESLI_FILES: [File; 1] = [File {
    name: "qwen35-0.8b-muesli-v12-Q4_K_M.gguf",
    bytes: 529_296_832,
    sha256: "3e3eabc91542e66f672230b7361917f5fa3a1e06ace61e8157c7a34d121abf8a",
    repo: SMART_REPO,
}];

pub static MODELS: [Model; 2] = [
    Model {
        id: NANO_ID,
        kind: Kind::Speech,
        title: "Cohere Transcribe 2 Nano",
        folder: NANO_ID,
        files: &NANO_FILES,
    },
    Model {
        id: SMART_ID,
        kind: Kind::Cleanup,
        title: "Muesli Cleanup 0.8B",
        folder: SMART_FOLDER,
        files: &MUESLI_FILES,
    },
];

pub fn model(id: &str) -> Option<&'static Model> {
    MODELS.iter().find(|one| one.id == id)
}

pub fn recommended_id(_total_memory_bytes: u64) -> &'static str {
    NANO_ID
}

/// What tidies a local take's words: Smart only while chosen and downloaded.
pub fn cleanup_mode(chosen: &str, ready: bool) -> &'static str {
    if chosen == "smart" && ready { "smart" } else { "normal" }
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

    #[test]
    fn matches_the_phone_catalogue() {
        for file in MODELS.iter().flat_map(|model| model.files) {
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
        assert_eq!(model("nano").unwrap().files.len(), 2);
        assert_eq!(model("smart").unwrap().files.len(), 1);
        assert_eq!(recommended_id(4 << 30), "nano");
        assert!(TYPESCRIPT.contains("cohere-transcribe-2.0-nano-Q8_0.gguf"));
    }

    #[test]
    fn a_take_asks_for_a_bounded_budget() {
        assert_eq!(cleanup_tokens("one two"), 68);
        assert_eq!(cleanup_tokens(&"word ".repeat(5000)), CLEANUP_MAX_TOKENS);
    }

    #[test]
    fn only_files_the_catalogue_no_longer_names_are_stale() {
        let nano = model("nano").unwrap();
        let stale = stale_files(
            nano,
            [
                "cohere-transcribe-2.0-nano-Q8_0.gguf",
                "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf.part",
                "fluid_speech_pro_encoder_20s_i8.tflite",
            ],
        );
        assert_eq!(stale, vec!["fluid_speech_pro_encoder_20s_i8.tflite".to_string()]);
    }

    #[test]
    fn smart_runs_only_when_chosen_and_ready() {
        assert_eq!(cleanup_mode("smart", true), "smart");
        assert_eq!(cleanup_mode("smart", false), "normal");
        assert_eq!(cleanup_mode("normal", true), "normal");
    }

    #[test]
    fn a_url_points_at_the_pinned_revision() {
        assert_eq!(
            url(&model("smart").unwrap().files[0]),
            "https://huggingface.co/Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf/resolve/main/qwen35-0.8b-muesli-v12-Q4_K_M.gguf"
        );
    }
}
