// The desktop runner the Smart cleanup bench drives (bench/smart_cleanup): the phone's own turn
// (smart_complete.h) built against the same llama.cpp commit, so a bench run reads the prompt, the
// cached prefix and the lookup decoding the phone runs rather than a Python binding's.
//
// Usage: smart_cli MODEL.gguf THREADS < requests
// Each request is `prefix US body US max_tokens US lookup RS` (US = 0x1f, RS = 0x1e), and each answer
// is one JSON line. The model loads once, as on the phone, so later requests reuse the prefix.
#include <cstdio>
#include <iostream>
#include <iterator>
#include <sstream>
#include <string>
#include <vector>

#include "smart_complete.h"

namespace {

std::vector<std::string> split(const std::string &text, char by) {
    std::vector<std::string> parts;
    std::string part;
    std::istringstream in(text);
    while (std::getline(in, part, by)) parts.push_back(part);
    return parts;
}

void quiet(ggml_log_level, const char *, void *) {}

}  // namespace

int main(int argc, char **argv) {
    if (argc < 3) {
        std::fprintf(stderr, "usage: %s MODEL.gguf THREADS < requests\n", argv[0]);
        return 1;
    }
    llama_log_set(quiet, nullptr);
    llama_backend_init();
    llama_model_params mp = llama_model_default_params();
    mp.n_gpu_layers = 0;
    smart::Session s;
    s.model = llama_model_load_from_file(argv[1], mp);
    if (!s.model) {
        std::fprintf(stderr, "failed to load %s\n", argv[1]);
        return 1;
    }
    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = 4096;
    cp.n_threads = std::stoi(argv[2]);
    cp.n_threads_batch = cp.n_threads;
    cp.n_rs_seq = smart::ROLLBACK_STATES;
    s.ctx = llama_init_from_model(s.model, cp);
    if (!s.ctx) {
        std::fprintf(stderr, "failed to create a context\n");
        return 1;
    }
    const std::string all((std::istreambuf_iterator<char>(std::cin)), std::istreambuf_iterator<char>());
    for (const std::string &request : split(all, '\x1e')) {
        const std::vector<std::string> f = split(request, '\x1f');
        if (f.size() != 4) continue;
        const smart::Result r = smart::complete(s, f[0], f[1], std::stoi(f[2]), f[3] == "1");
        std::cout << "{\"text\":\"" << smart::json_escape(r.text) << "\",\"ok\":" << (r.ok ? "true" : "false")
                  << ",\"error\":\"" << smart::json_escape(r.error) << "\",\"promptTokens\":" << r.prompt_tokens
                  << ",\"cachedTokens\":" << r.cached_tokens << ",\"generated\":" << r.generated
                  << ",\"drafted\":" << r.drafted << ",\"accepted\":" << r.accepted
                  << ",\"promptMs\":" << r.prompt_ms << ",\"generateMs\":" << r.generate_ms << "}"
                  << std::endl;
    }
    llama_free(s.ctx);
    llama_model_free(s.model);
    return 0;
}
