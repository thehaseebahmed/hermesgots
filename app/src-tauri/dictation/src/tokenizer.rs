//! Reads the model's `tokenizer.json` and turns the transducer's token ids into text, as the phone's
//! `LocalSttTokenizer.kt` does: special tokens are skipped, repeated ids kept, and SentencePiece's `▁`
//! marks a space.

use std::collections::HashSet;

pub struct Tokenizer {
    tokens: Vec<String>,
    special: HashSet<u32>,
}

impl Tokenizer {
    pub fn from_json(json: &str) -> Result<Self, String> {
        let root: serde_json::Value =
            serde_json::from_str(json).map_err(|error| format!("tokenizer.json: {error}"))?;
        let vocab = root["model"]["vocab"]
            .as_object()
            .ok_or("tokenizer.json has no model.vocab")?;
        let size = vocab
            .values()
            .filter_map(|id| id.as_u64())
            .max()
            .map_or(0, |max| max + 1);
        let mut tokens = vec![String::new(); size as usize];
        for (token, id) in vocab {
            if let Some(id) = id.as_u64() {
                tokens[id as usize] = token.clone();
            }
        }
        let special = root["added_tokens"]
            .as_array()
            .map(|added| {
                added
                    .iter()
                    .filter(|one| one["special"].as_bool() == Some(true))
                    .filter_map(|one| one["id"].as_u64().map(|id| id as u32))
                    .collect()
            })
            .unwrap_or_default();
        Ok(Self { tokens, special })
    }

    pub fn decode(&self, ids: &[u32]) -> String {
        let mut out = String::new();
        for id in ids {
            if self.special.contains(id) {
                continue;
            }
            if let Some(token) = self.tokens.get(*id as usize) {
                out.push_str(token);
            }
        }
        out.replace('▁', " ").trim().to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joins_pieces_and_skips_special_tokens() {
        let json = r#"{
          "model": {"vocab": {"<unk>": 0, "▁hello": 1, "▁wor": 2, "ld": 3}},
          "added_tokens": [{"id": 0, "special": true}]
        }"#;
        let tokenizer = Tokenizer::from_json(json).unwrap();
        assert_eq!(tokenizer.decode(&[0, 1, 2, 3, 9]), "hello world");
        assert_eq!(tokenizer.decode(&[1, 1]), "hello hello");
    }
}
