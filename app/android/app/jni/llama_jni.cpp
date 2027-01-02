// JNI bridge between the Kotlin API (dev.ffmpegkit.llama.LlamaJNI) and llama.cpp.
// Uses the core llama.h API only (no examples "common" lib). Produces
// libllama_jni.so; Kotlin loads ggml, llama, then llama_jni.
//
// Native entry points (must match LlamaJNI.kt):
//   nativeLoadModel(path, nCtx, nThreads, nGpuLayers)                 -> jlong handle
//   nativeComplete(handle, prompt, system, maxTokens, temp, topP, topK, seed) -> jstring (JSON)
//   nativeCompleteTurn(handle, prefix, body, maxTokens, lookup)       -> jstring (JSON)
//   nativeEmbed(handle, text)                                         -> jfloatArray
//   nativeReleaseModel(handle)                                        -> void
//   nativeGetSystemInfo()                                             -> jstring

#include <jni.h>
#include <android/log.h>
#include <string>
#include <vector>

#include "llama.h"
#include "ggml-backend.h"
#include "mtmd.h"
#include "mtmd-helper.h"
#include "smart_complete.h"

#define LOG_TAG "llama-jni"
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

namespace {

struct LlamaCtx {
    llama_model *model = nullptr;
    llama_context *ctx = nullptr;
    int n_threads = 4;
    // Speech-to-text: the audio encoder/projector for Cohere Transcribe 2 Nano.
    mtmd_context *mtmd = nullptr;
    // Smart cleanup's turn: the saved prefix state lives here, beside the context it belongs to.
    smart::Session session;
};

bool g_backend_ready = false;

std::string jstr(JNIEnv *env, jstring s) {
    if (!s) return {};
    const char *c = env->GetStringUTFChars(s, nullptr);
    std::string out = c ? c : "";
    if (c) env->ReleaseStringUTFChars(s, c);
    return out;
}

std::vector<llama_token> tokenize(const llama_vocab *vocab, const std::string &text,
                                  bool add_special) {
    int n = -llama_tokenize(vocab, text.c_str(), (int32_t) text.size(),
                            nullptr, 0, add_special, true);
    std::vector<llama_token> tokens(n);
    int check = llama_tokenize(vocab, text.c_str(), (int32_t) text.size(),
                               tokens.data(), (int32_t) tokens.size(), add_special, true);
    if (check < 0) tokens.clear();
    return tokens;
}

std::string token_to_piece(const llama_vocab *vocab, llama_token token) {
    char buf[256];
    int n = llama_token_to_piece(vocab, token, buf, sizeof(buf), 0, true);
    if (n < 0) return {};
    return std::string(buf, n);
}

// Format the (system,user) turn with the model's built-in chat template, falling
// back to a plain concatenation if the model has none.
std::string build_prompt(const llama_model *model, const std::string &system,
                         const std::string &user) {
    const char *tmpl = llama_model_chat_template(model, nullptr);
    if (!tmpl) {
        return system.empty() ? user : (system + "\n\n" + user);
    }
    std::vector<llama_chat_message> msgs;
    if (!system.empty()) msgs.push_back({"system", system.c_str()});
    msgs.push_back({"user", user.c_str()});
    std::vector<char> buf(user.size() + system.size() + 2048);
    int32_t n = llama_chat_apply_template(tmpl, msgs.data(), msgs.size(), true,
                                          buf.data(), (int32_t) buf.size());
    if (n > (int32_t) buf.size()) {
        buf.resize(n);
        n = llama_chat_apply_template(tmpl, msgs.data(), msgs.size(), true,
                                      buf.data(), (int32_t) buf.size());
    }
    if (n < 0) return system.empty() ? user : (system + "\n\n" + user);
    return std::string(buf.data(), n);
}

llama_sampler *make_sampler(float temp, float topP, int topK, int seed) {
    llama_sampler *smpl = llama_sampler_chain_init(llama_sampler_chain_default_params());
    if (temp <= 0.0f) {
        llama_sampler_chain_add(smpl, llama_sampler_init_greedy());
    } else {
        llama_sampler_chain_add(smpl, llama_sampler_init_top_k(topK));
        llama_sampler_chain_add(smpl, llama_sampler_init_top_p(topP, 1));
        llama_sampler_chain_add(smpl, llama_sampler_init_temp(temp));
        llama_sampler_chain_add(smpl, llama_sampler_init_dist(
                seed < 0 ? LLAMA_DEFAULT_SEED : (uint32_t) seed));
    }
    return smpl;
}

} // namespace

extern "C" {

JNIEXPORT jlong JNICALL
Java_dev_ffmpegkit_llama_LlamaJNI_nativeLoadModel(
        JNIEnv *env, jobject, jstring path, jint nCtx, jint nThreads, jint nGpuLayers) {
    if (!g_backend_ready) {
        llama_backend_init();
        g_backend_ready = true;
    }
    auto *h = new LlamaCtx();
    h->n_threads = nThreads;

    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = nGpuLayers;
    h->model = llama_model_load_from_file(jstr(env, path).c_str(), mp);
    if (!h->model) {
        LOGE("failed to load model");
        delete h;
        return 0;
    }

    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = (uint32_t) nCtx;
    cp.n_threads = nThreads;
    cp.n_threads_batch = nThreads;
    // Room to roll back a rejected lookup draft on a hybrid model (smart_complete.h).
    cp.n_rs_seq = smart::ROLLBACK_STATES;
    h->ctx = llama_init_from_model(h->model, cp);
    if (!h->ctx) {
        LOGE("failed to create context");
        llama_model_free(h->model);
        delete h;
        return 0;
    }
    h->session.model = h->model;
    h->session.ctx = h->ctx;
    return reinterpret_cast<jlong>(h);
}

JNIEXPORT jstring JNICALL
Java_dev_ffmpegkit_llama_LlamaJNI_nativeComplete(
        JNIEnv *env, jobject, jlong handle, jstring prompt, jstring system,
        jint maxTokens, jfloat temp, jfloat topP, jint topK, jint seed) {
    auto *h = reinterpret_cast<LlamaCtx *>(handle);
    if (!h || !h->ctx) return env->NewStringUTF("{}");

    const llama_vocab *vocab = llama_model_get_vocab(h->model);
    const std::string text = build_prompt(h->model, jstr(env, system), jstr(env, prompt));

    // Each complete() is a fresh single turn: reset the KV cache so successive calls
    // on the same model don't bleed context into one another.
    llama_memory_clear(llama_get_memory(h->ctx), true);

    std::vector<llama_token> tokens = tokenize(vocab, text, true);
    const int n_prompt = (int) tokens.size();

    llama_sampler *smpl = make_sampler(temp, topP, topK, seed);

    const int64_t t0 = llama_time_us();
    llama_batch batch = llama_batch_get_one(tokens.data(), (int32_t) tokens.size());
    if (llama_decode(h->ctx, batch) != 0) {
        llama_sampler_free(smpl);
        return env->NewStringUTF("{\"text\":\"\",\"error\":\"decode failed\"}");
    }
    const int64_t t1 = llama_time_us();

    std::string out;
    int n_gen = 0;
    for (; n_gen < maxTokens; n_gen++) {
        llama_token id = llama_sampler_sample(smpl, h->ctx, -1);
        if (llama_vocab_is_eog(vocab, id)) break;
        llama_sampler_accept(smpl, id);
        out += token_to_piece(vocab, id);
        llama_batch nb = llama_batch_get_one(&id, 1);
        if (llama_decode(h->ctx, nb) != 0) break;
    }
    const int64_t t2 = llama_time_us();

    llama_sampler_free(smpl);

    const long prompt_ms = (long) ((t1 - t0) / 1000);
    const long gen_ms = (long) ((t2 - t1) / 1000);
    const float tps = gen_ms > 0 ? (n_gen * 1000.0f / gen_ms) : 0.0f;

    std::string json = "{\"text\":\"" + smart::json_escape(out) +
        "\",\"tokensGenerated\":" + std::to_string(n_gen) +
        ",\"promptTokens\":" + std::to_string(n_prompt) +
        ",\"tokensPerSecond\":" + std::to_string(tps) +
        ",\"promptEvalTimeMs\":" + std::to_string(prompt_ms) +
        ",\"generateTimeMs\":" + std::to_string(gen_ms) + "}";
    return env->NewStringUTF(json.c_str());
}

// One Smart cleanup turn, written out in full by the caller with no chat template, answered greedily;
// `lookup` turns on prompt lookup decoding. See smart_complete.h.
JNIEXPORT jstring JNICALL
Java_dev_ffmpegkit_llama_LlamaJNI_nativeCompleteTurn(
        JNIEnv *env, jobject, jlong handle, jstring prefix, jstring body, jint maxTokens,
        jboolean lookup) {
    auto *h = reinterpret_cast<LlamaCtx *>(handle);
    if (!h || !h->ctx) return env->NewStringUTF("{}");
    const smart::Result r = smart::complete(h->session, jstr(env, prefix), jstr(env, body),
                                            (int) maxTokens, lookup == JNI_TRUE);
    if (!r.ok) {
        return env->NewStringUTF(("{\"text\":\"\",\"error\":\"" + smart::json_escape(r.error) + "\"}").c_str());
    }
    const float tps = r.generate_ms > 0 ? (r.generated * 1000.0f / r.generate_ms) : 0.0f;
    std::string json = "{\"text\":\"" + smart::json_escape(r.text) +
        "\",\"tokensGenerated\":" + std::to_string(r.generated) +
        ",\"promptTokens\":" + std::to_string(r.prompt_tokens) +
        ",\"cachedTokens\":" + std::to_string(r.cached_tokens) +
        ",\"drafted\":" + std::to_string(r.drafted) +
        ",\"accepted\":" + std::to_string(r.accepted) +
        ",\"tokensPerSecond\":" + std::to_string(tps) +
        ",\"promptEvalTimeMs\":" + std::to_string(r.prompt_ms) +
        ",\"generateTimeMs\":" + std::to_string(r.generate_ms) + "}";
    return env->NewStringUTF(json.c_str());
}

JNIEXPORT jfloatArray JNICALL
Java_dev_ffmpegkit_llama_LlamaJNI_nativeEmbed(
        JNIEnv *env, jobject, jlong handle, jstring text) {
    auto *h = reinterpret_cast<LlamaCtx *>(handle);
    if (!h || !h->ctx) return env->NewFloatArray(0);

    const llama_vocab *vocab = llama_model_get_vocab(h->model);
    std::vector<llama_token> tokens = tokenize(vocab, jstr(env, text), true);
    const int n_tok = (int) tokens.size();

    // Embeddings must be explicitly enabled or llama_get_embeddings_* returns null.
    // Toggle it on for this call and restore generation mode afterwards.
    llama_set_embeddings(h->ctx, true);
    llama_memory_clear(llama_get_memory(h->ctx), true);
    llama_batch batch = llama_batch_get_one(tokens.data(), (int32_t) n_tok);
    if (llama_decode(h->ctx, batch) != 0) {
        llama_set_embeddings(h->ctx, false);
        return env->NewFloatArray(0);
    }

    const int n_embd = llama_model_n_embd(h->model);
    // Pooled sequence embedding (embedding models); fall back to the last token's
    // hidden state (plain LLMs with no pooling configured).
    const float *emb = llama_get_embeddings_seq(h->ctx, 0);
    if (!emb) emb = llama_get_embeddings_ith(h->ctx, n_tok - 1);
    if (!emb) emb = llama_get_embeddings(h->ctx);
    llama_set_embeddings(h->ctx, false);
    if (!emb) return env->NewFloatArray(0);

    jfloatArray arr = env->NewFloatArray(n_embd);
    env->SetFloatArrayRegion(arr, 0, n_embd, emb);
    return arr;
}

// Nano speech-to-text: the decoder GGUF plus its audio projector (mmproj) through llama.cpp/mtmd.
JNIEXPORT jlong JNICALL
Java_dev_ffmpegkit_llama_LlamaJNI_nativeLoadTranscriber(
        JNIEnv *env, jobject, jstring modelPath, jstring mmprojPath,
        jint nCtx, jint nThreads, jint nGpuLayers) {
    if (!g_backend_ready) {
        ggml_backend_load_all();
        llama_backend_init();
        g_backend_ready = true;
    }
    auto *h = new LlamaCtx();
    h->n_threads = nThreads;
    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = nGpuLayers;
    const std::string decoder = jstr(env, modelPath);
    h->model = llama_model_load_from_file(decoder.c_str(), mp);
    if (!h->model) {
        LOGE("failed to load speech model");
        delete h;
        return 0;
    }
    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = (uint32_t) nCtx;
    cp.n_batch = (uint32_t) nCtx;
    cp.n_threads = nThreads;
    cp.n_threads_batch = nThreads;
    h->ctx = llama_init_from_model(h->model, cp);
    if (!h->ctx) {
        LOGE("failed to create speech context");
        llama_model_free(h->model);
        delete h;
        return 0;
    }
    mtmd_context_params mparams = mtmd_context_params_default();
    mparams.use_gpu = nGpuLayers > 0;
    mparams.print_timings = false;
    mparams.n_threads = nThreads;
    mparams.flash_attn_type = LLAMA_FLASH_ATTN_TYPE_AUTO;
    mparams.warmup = false;
    const std::string projector = jstr(env, mmprojPath);
    h->mtmd = mtmd_init_from_file(projector.c_str(), h->model, mparams);
    if (!h->mtmd) {
        LOGE("failed to load audio projector");
        llama_free(h->ctx);
        llama_model_free(h->model);
        delete h;
        return 0;
    }
    return reinterpret_cast<jlong>(h);
}

JNIEXPORT jstring JNICALL
Java_dev_ffmpegkit_llama_LlamaJNI_nativeTranscribe(
        JNIEnv *env, jobject, jlong handle, jfloatArray samplesArray, jboolean clean) {
    auto *h = reinterpret_cast<LlamaCtx *>(handle);
    if (!h || !h->ctx || !h->mtmd) {
        return env->NewStringUTF("{\"text\":\"\",\"error\":\"speech model is not loaded\"}");
    }
    const jsize n_samples = env->GetArrayLength(samplesArray);
    std::vector<float> samples((size_t) n_samples);
    if (n_samples > 0) {
        env->GetFloatArrayRegion(samplesArray, 0, n_samples, samples.data());
    }
    if (samples.empty()) {
        return env->NewStringUTF("{\"text\":\"\",\"tokensGenerated\":0,\"promptEvalTimeMs\":0,\"generateTimeMs\":0}");
    }
    const llama_vocab *vocab = llama_model_get_vocab(h->model);
    const int64_t t_start = llama_time_us();
    llama_memory_clear(llama_get_memory(h->ctx), true);

    // The model's own turn: audio, then the decoder prompt that selects verbatim output and
    // auto-detects the language.
    const char *marker = mtmd_default_marker();
    const std::string task = std::string(clean ? "<|clean|>" : "<|verbatim|>") + "<|unklang|>";
    const std::string prompt = std::string(marker) + " " +
        "<|startofcontext|>" + "<|startoftranscript|>" + "<|pnc|>" + task;

    mtmd_bitmap *bitmap = mtmd_bitmap_init_from_audio(samples.size(), samples.data());
    if (!bitmap) {
        return env->NewStringUTF("{\"text\":\"\",\"error\":\"could not read audio\"}");
    }
    mtmd_input_chunks *chunks = mtmd_input_chunks_init();
    mtmd_input_text text{prompt.c_str(), prompt.size(), false, true};
    const mtmd_bitmap *bitmaps[1] = { bitmap };
    const int32_t tok = mtmd_tokenize(h->mtmd, chunks, &text, bitmaps, 1);
    if (tok != 0) {
        mtmd_bitmap_free(bitmap);
        mtmd_input_chunks_free(chunks);
        return env->NewStringUTF("{\"text\":\"\",\"error\":\"could not tokenize audio\"}");
    }

    const int32_t n_batch = llama_n_batch(h->ctx);
    const size_t n_chunks = mtmd_input_chunks_size(chunks);
    std::vector<size_t> media_idx;
    for (size_t i = 0; i < n_chunks; i++) {
        if (mtmd_input_chunk_get_type(mtmd_input_chunks_get(chunks, i)) != MTMD_INPUT_CHUNK_TYPE_TEXT) {
            media_idx.push_back(i);
        }
    }
    if (media_idx.empty()) {
        mtmd_input_chunks_free(chunks);
        mtmd_bitmap_free(bitmap);
        return env->NewStringUTF("{\"text\":\"\",\"error\":\"no audio in model input\"}");
    }
    const bool is_enc_dec = llama_model_has_encoder(h->model) && llama_model_has_decoder(h->model);
    const size_t passes = (is_enc_dec && media_idx.size() > 1) ? media_idx.size() : 1;
    std::string out;
    int n_gen = 0;
    int64_t eval_us = 0;
    int64_t gen_us = 0;
    llama_sampler *smpl = llama_sampler_chain_init(llama_sampler_chain_default_params());
    llama_sampler_chain_add(smpl, llama_sampler_init_greedy());
    int32_t eval_error = 0;
    for (size_t pass = 0; pass < passes && eval_error == 0; pass++) {
        const int64_t t_eval_start = llama_time_us();
        if (pass > 0) {
            llama_memory_clear(llama_get_memory(h->ctx), true);
            llama_sampler_reset(smpl);
        }
        llama_pos n_past = 0;
        mtmd_batch *mbatch = nullptr;
        for (size_t i = 0; i < n_chunks && eval_error == 0; i++) {
            const mtmd_input_chunk *chunk = mtmd_input_chunks_get(chunks, i);
            const auto type = mtmd_input_chunk_get_type(chunk);
            if (type == MTMD_INPUT_CHUNK_TYPE_TEXT) {
                llama_pos next = n_past;
                eval_error = mtmd_helper_eval_chunk_single(
                    h->mtmd, h->ctx, chunk, n_past, 0, n_batch, i == n_chunks - 1, &next);
                n_past = next;
            } else {
                if (passes > 1 && i != media_idx[pass]) continue;
                if (!mbatch) {
                    mbatch = mtmd_batch_init(h->mtmd);
                    if (mtmd_batch_add_chunk(mbatch, chunk) != 0 || mtmd_batch_encode(mbatch) != 0) {
                        eval_error = 1;
                        break;
                    }
                }
                float *embd = mtmd_batch_get_output_embd(mbatch, chunk);
                if (!embd) {
                    eval_error = 1;
                    break;
                }
                llama_pos next = n_past;
                eval_error = mtmd_helper_decode_image_chunk(
                    h->mtmd, h->ctx, chunk, embd, n_past, 0, n_batch, &next, nullptr, nullptr);
                n_past = next;
            }
        }
        if (mbatch) mtmd_batch_free(mbatch);
        if (eval_error != 0) break;
        const int64_t t_gen_start = llama_time_us();
        eval_us += t_gen_start - t_eval_start;
        std::string pass_out;
        int pass_gen = 0;
        const int max_tokens = 1024;
        for (; pass_gen < max_tokens; pass_gen++) {
            const llama_token id = llama_sampler_sample(smpl, h->ctx, -1);
            if (llama_vocab_is_eog(vocab, id)) break;
            if (!llama_vocab_is_control(vocab, id)) {
                pass_out += token_to_piece(vocab, id);
            }
            llama_batch batch = llama_batch_init(1, 0, 1);
            batch.token[0] = id;
            batch.pos[0] = n_past++;
            batch.n_seq_id[0] = 1;
            batch.seq_id[0][0] = 0;
            batch.logits[0] = 1;
            const int32_t dec = llama_decode(h->ctx, batch);
            llama_batch_free(batch);
            if (dec != 0) break;
        }
        n_gen += pass_gen;
        gen_us += llama_time_us() - t_gen_start;
        if (!pass_out.empty()) {
            if (!out.empty()) out += " ";
            out += pass_out;
        }
    }
    llama_sampler_free(smpl);
    mtmd_input_chunks_free(chunks);
    mtmd_bitmap_free(bitmap);
    if (eval_error != 0) {
        return env->NewStringUTF("{\"text\":\"\",\"error\":\"could not run speech model\"}");
    }
    const long prompt_ms = (long) (eval_us / 1000);
    const long generate_ms = (long) (gen_us / 1000);
    const std::string json = "{\"text\":\"" + smart::json_escape(out) +
        "\",\"tokensGenerated\":" + std::to_string(n_gen) +
        ",\"promptEvalTimeMs\":" + std::to_string(prompt_ms) +
        ",\"generateTimeMs\":" + std::to_string(generate_ms) + "}";
    return env->NewStringUTF(json.c_str());
}

JNIEXPORT void JNICALL
Java_dev_ffmpegkit_llama_LlamaJNI_nativeReleaseModel(JNIEnv *, jobject, jlong handle) {
    auto *h = reinterpret_cast<LlamaCtx *>(handle);
    if (!h) return;
    if (h->mtmd) mtmd_free(h->mtmd);
    if (h->ctx) llama_free(h->ctx);
    if (h->model) llama_model_free(h->model);
    delete h;
}

JNIEXPORT jstring JNICALL
Java_dev_ffmpegkit_llama_LlamaJNI_nativeGetSystemInfo(JNIEnv *env, jobject) {
    return env->NewStringUTF(llama_print_system_info());
}

} // extern "C"
