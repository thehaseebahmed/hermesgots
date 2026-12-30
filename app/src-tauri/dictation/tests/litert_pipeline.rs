//! The engine end to end on the real LiteRT runtime, over stand-in graphs with the model's own
//! signatures, inputs and outputs (`scripts/make-stand-in-models.py` writes them). The mel graph passes
//! audio through as features, the encoder passes three frames on, and the joint emits the token each
//! frame carries in its first value, so the words that come out prove the buffers, the signature
//! lookup by name, the slot order and the TDT loop are wired the way the real graphs need.
//!
//! Runs where `GOTS_LITERT_DIR` names a folder holding `libLiteRt` and `GOTS_STAND_IN_MODELS` the
//! stand-in graphs; skipped elsewhere, since neither ships in the repository.

use std::path::PathBuf;

use gots_dictation::{audio, stt};

#[test]
fn hears_the_stand_in_graphs() {
    let (Some(runtime), Some(models)) = (
        std::env::var_os("GOTS_LITERT_DIR"),
        std::env::var_os("GOTS_STAND_IN_MODELS"),
    ) else {
        eprintln!("GOTS_LITERT_DIR or GOTS_STAND_IN_MODELS unset; skipped");
        return;
    };
    let folder = PathBuf::from(models);
    std::fs::write(
        folder.join("tokenizer.json"),
        r#"{"model":{"vocab":{"<unk>":0,"▁hello":1,"▁wor":2,"ld":3}},"added_tokens":[{"id":0,"special":true}]}"#,
    )
    .unwrap();
    let mut samples = vec![0.0f32; audio::RATE * 2];
    samples[0] = 1.0;
    samples[640] = 2.0;
    samples[1280] = 3.0;
    let mut engine = stt::Engine::new(PathBuf::from(runtime));
    assert!(engine.available());
    let heard = engine
        .transcribe("lite", &folder, &samples)
        .expect("the pipeline runs");
    assert_eq!(heard.text, "hello world");
    assert_eq!(heard.backend, "CPU");
    // A second take reuses the loaded graphs and their buffers.
    let again = engine.transcribe("lite", &folder, &samples).unwrap();
    assert_eq!(again.text, "hello world");
}
