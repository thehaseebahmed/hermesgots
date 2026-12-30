// One Smart cleanup turn on llama.cpp's core API: the phone's JNI bridge (llama_jni.cpp) and the
// desktop bench's runner (smart_cli.cpp) both call this, so the bench measures the path the phone
// runs, prompt format and decoding included.
//
// A turn is a fixed `prefix` (the model's instructions, the same on every take) and a `body` (the
// take's words and the end of the turn), both written out in full by the caller: no chat template
// is applied, so each model gets the exact format it was trained on.
//
// Two things make it faster than a plain token-by-token loop, and neither changes a greedy reply:
//   - The prefix's state is kept after the first take and restored on the next one, so the fixed
//     instructions are read once per load rather than once per take.
//   - Prompt lookup decoding: a cleanup mostly copies its input, so the tokens that followed the
//     last two tokens the last time they appeared are proposed as a draft and checked in one batch.
//     Every proposed token is kept only where greedy decoding would have chosen it anyway, so the
//     reply is the reply the plain loop writes. A rejected draft is rolled back with
//     `llama_memory_seq_rm`, which a hybrid model (Qwen3.5, LFM2) can do only for the last
//     `n_rs_seq` positions: the context must be created with `n_rs_seq` > LOOKUP_DRAFT.
#pragma once

#include <cstdint>
#include <cstdio>
#include <string>
#include <vector>

#include "llama.h"

namespace smart {

// Up to this many tokens are proposed per draft, after a match of LOOKUP_MATCH tokens: three after
// two was the fastest of the settings measured in the bench this was taken from.
constexpr int LOOKUP_DRAFT = 3;
constexpr int LOOKUP_MATCH = 2;

// The recurrent-state snapshots a context keeps for rollback: one per drafted token and the token
// it was proposed after.
constexpr uint32_t ROLLBACK_STATES = LOOKUP_DRAFT + 1;

// `in` (UTF-8) as the inside of a JSON string in plain ASCII. JNI's NewStringUTF reads *modified*
// UTF-8, so an emoji in a reply, or a character the token cap cut in half, aborts a process that
// checks its JNI calls. Escaping everything past ASCII leaves nothing for it to misread; bytes that
// are not a whole character are dropped.
inline std::string json_escape(const std::string &in) {
    std::string o;
    o.reserve(in.size() + 8);
    char buf[16];
    const size_t n = in.size();
    for (size_t i = 0; i < n;) {
        const auto c = (unsigned char) in[i];
        if (c < 0x80) {
            switch (c) {
                case '"': o += "\\\""; break;
                case '\\': o += "\\\\"; break;
                case '\n': o += "\\n"; break;
                case '\r': o += "\\r"; break;
                case '\t': o += "\\t"; break;
                default:
                    if (c < 0x20) {
                        std::snprintf(buf, sizeof(buf), "\\u%04x", c);
                        o += buf;
                    } else {
                        o += (char) c;
                    }
            }
            ++i;
            continue;
        }
        const size_t len = c >= 0xF0 && c < 0xF5 ? 4 : c >= 0xE0 && c < 0xF0 ? 3 : c >= 0xC2 && c < 0xE0 ? 2 : 0;
        uint32_t point = len == 4 ? c & 0x07 : len == 3 ? c & 0x0F : c & 0x1F;
        size_t read = 1;
        while (read < len && i + read < n && ((unsigned char) in[i + read] & 0xC0) == 0x80) {
            point = (point << 6) | ((unsigned char) in[i + read] & 0x3F);
            ++read;
        }
        if (len == 0 || read < len) {
            i += read;
            continue;
        }
        if (point >= 0x10000) {
            point -= 0x10000;
            std::snprintf(buf, sizeof(buf), "\\u%04x\\u%04x", 0xD800 + (point >> 10), 0xDC00 + (point & 0x3FF));
        } else {
            std::snprintf(buf, sizeof(buf), "\\u%04x", point);
        }
        o += buf;
        i += len;
    }
    return o;
}

struct Session {
    llama_model *model = nullptr;
    llama_context *ctx = nullptr;
    // The prefix whose state is saved in `prefix_state`, and its tokens.
    std::string prefix;
    std::vector<llama_token> prefix_tokens;
    std::vector<uint8_t> prefix_state;
};

struct Result {
    std::string text;
    bool ok = false;
    const char *error = "";
    int prompt_tokens = 0;
    int cached_tokens = 0;
    int generated = 0;
    int drafted = 0;
    int accepted = 0;
    long prompt_ms = 0;
    long generate_ms = 0;
};

inline std::vector<llama_token> tokenize(const llama_vocab *vocab, const std::string &text,
                                         bool add_special) {
    int n = -llama_tokenize(vocab, text.c_str(), (int32_t) text.size(), nullptr, 0, add_special,
                            true);
    if (n <= 0) return {};
    std::vector<llama_token> tokens(n);
    int check = llama_tokenize(vocab, text.c_str(), (int32_t) text.size(), tokens.data(),
                               (int32_t) tokens.size(), add_special, true);
    if (check < 0) tokens.clear();
    return tokens;
}

inline std::string piece(const llama_vocab *vocab, llama_token token) {
    char buf[256];
    int n = llama_token_to_piece(vocab, token, buf, sizeof(buf), 0, false);
    if (n < 0) return {};
    return std::string(buf, n);
}

// The highest-scoring token at output `i`, the first one on a tie: what the greedy sampler picks.
inline llama_token argmax(llama_context *ctx, const llama_vocab *vocab, int32_t i) {
    const float *logits = llama_get_logits_ith(ctx, i);
    const int n_vocab = llama_vocab_n_tokens(vocab);
    llama_token best = 0;
    for (llama_token t = 1; t < n_vocab; t++) {
        if (logits[t] > logits[best]) best = t;
    }
    return best;
}

// Decodes `tokens` at positions [pos, pos + n), asking for logits on every one when `all` is set
// and on the last one otherwise.
inline bool decode(llama_context *ctx, const llama_token *tokens, int n, int pos, bool all) {
    llama_batch batch = llama_batch_init(n, 0, 1);
    for (int i = 0; i < n; i++) {
        batch.token[i] = tokens[i];
        batch.pos[i] = pos + i;
        batch.n_seq_id[i] = 1;
        batch.seq_id[i][0] = 0;
        batch.logits[i] = all || i == n - 1;
    }
    batch.n_tokens = n;
    const bool ok = llama_decode(ctx, batch) == 0;
    llama_batch_free(batch);
    return ok;
}

// The tokens that followed the latest earlier occurrence of `history`'s last LOOKUP_MATCH tokens,
// up to LOOKUP_DRAFT of them; empty when they never occurred before.
inline std::vector<llama_token> draft_from(const std::vector<llama_token> &history, size_t from) {
    std::vector<llama_token> draft;
    const size_t n = history.size();
    if (n < from + LOOKUP_MATCH + 1) return draft;
    const llama_token *tail = history.data() + n - LOOKUP_MATCH;
    for (size_t start = n - LOOKUP_MATCH; start-- > from;) {
        bool match = true;
        for (int k = 0; k < LOOKUP_MATCH; k++) {
            if (history[start + k] != tail[k]) {
                match = false;
                break;
            }
        }
        if (!match) continue;
        for (size_t j = start + LOOKUP_MATCH; j < n && (int) draft.size() < LOOKUP_DRAFT; j++) {
            draft.push_back(history[j]);
        }
        break;
    }
    return draft;
}

// One cleanup turn: `prefix` then `body`, answered greedily for at most `max_tokens` tokens.
inline Result complete(Session &s, const std::string &prefix, const std::string &body,
                       int max_tokens, bool lookup) {
    Result r;
    const llama_vocab *vocab = llama_model_get_vocab(s.model);
    llama_memory_t mem = llama_get_memory(s.ctx);
    const int64_t t0 = llama_time_us();

    // The prefix: restored from the last take's state when it is the same text, read otherwise.
    bool restored = false;
    if (!s.prefix_state.empty() && s.prefix == prefix) {
        llama_memory_clear(mem, true);
        restored = llama_state_seq_set_data(s.ctx, s.prefix_state.data(), s.prefix_state.size(),
                                            0) == s.prefix_state.size();
    }
    if (!restored) {
        llama_memory_clear(mem, true);
        s.prefix.clear();
        s.prefix_state.clear();
        s.prefix_tokens = tokenize(vocab, prefix, true);
        if (s.prefix_tokens.empty() ||
            !decode(s.ctx, s.prefix_tokens.data(), (int) s.prefix_tokens.size(), 0, false)) {
            r.error = "prefix decode failed";
            return r;
        }
        const size_t size = llama_state_seq_get_size(s.ctx, 0);
        s.prefix_state.resize(size);
        if (llama_state_seq_get_data(s.ctx, s.prefix_state.data(), size, 0) == size) {
            s.prefix = prefix;
        } else {
            s.prefix_state.clear();
        }
    } else {
        r.cached_tokens = (int) s.prefix_tokens.size();
    }

    std::vector<llama_token> history = s.prefix_tokens;
    const std::vector<llama_token> words = tokenize(vocab, body, false);
    if (words.empty() || !decode(s.ctx, words.data(), (int) words.size(), (int) history.size(),
                                 false)) {
        r.error = "body decode failed";
        return r;
    }
    // A draft is looked up in the take and the reply, never in the fixed instructions.
    const size_t from = history.size();
    history.insert(history.end(), words.begin(), words.end());
    r.prompt_tokens = (int) history.size();
    const int64_t t1 = llama_time_us();

    // The logits the next token is read from: the last output of the last decode.
    int32_t out = -1;
    llama_token next = argmax(s.ctx, vocab, out);
    while (r.generated < max_tokens) {
        if (llama_vocab_is_eog(vocab, next)) break;
        r.text += piece(vocab, next);
        r.generated++;
        history.push_back(next);
        if (r.generated >= max_tokens) break;

        std::vector<llama_token> draft;
        if (lookup) {
            draft = draft_from(history, from);
            const int room = max_tokens - r.generated;
            if ((int) draft.size() > room) draft.resize(room);
        }
        const int pos = (int) history.size() - 1;
        std::vector<llama_token> batch = {next};
        batch.insert(batch.end(), draft.begin(), draft.end());
        if (!decode(s.ctx, batch.data(), (int) batch.size(), pos, !draft.empty())) {
            r.error = "decode failed";
            break;
        }
        if (draft.empty()) {
            next = argmax(s.ctx, vocab, -1);
            continue;
        }
        r.drafted += (int) draft.size();
        // Output i predicts the token after batch[i]: a drafted token is kept while it is the one
        // greedy decoding picks there, and the first pick that differs is the next token.
        int kept = 0;
        next = argmax(s.ctx, vocab, 0);
        while (kept < (int) draft.size() && next == draft[kept] && !llama_vocab_is_eog(vocab, next) &&
               r.generated < max_tokens) {
            r.text += piece(vocab, next);
            r.generated++;
            history.push_back(next);
            kept++;
            next = argmax(s.ctx, vocab, kept);
        }
        r.accepted += kept;
        if (kept < (int) draft.size()) {
            // The drafted tokens past the last one kept were read but not written: drop them.
            if (!llama_memory_seq_rm(mem, 0, pos + 1 + kept, -1)) {
                r.error = "rollback failed";
                break;
            }
        }
    }
    const int64_t t2 = llama_time_us();
    r.prompt_ms = (long) ((t1 - t0) / 1000);
    r.generate_ms = (long) ((t2 - t1) / 1000);
    r.ok = r.error[0] == '\0';
    return r;
}

}  // namespace smart
