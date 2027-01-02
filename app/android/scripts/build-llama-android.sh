#!/usr/bin/env bash
# Rebuild the llama.cpp that runs Smart cleanup, and drop it into the app.
#
# The published AAR (`dev.ffmpegkit-maintained:llama-android`) pins a July 2026 llama.cpp, which
# refuses Coot Scribe's GGUF with `missing tensor 'blk.0.ssm_beta.weight'`: the loader wants a tensor
# that model does not have. So the runtime is built here, at a llama.cpp commit that reads the model,
# and the app carries the result in `app/src/main/jniLibs/arm64-v8a`. See ADR 0285.
#
# What it does, in order:
#   1. clones llama.cpp at LLAMA_COMMIT (the commit that is known to load Coot Scribe),
#   2. builds the four ggml/llama shared libraries plus `libllama_jni.so` for arm64-v8a with the NDK,
#   3. strips and copies all five into the app, replacing what is there.
#
# Requires: git, cmake 3.22+, ninja or make, and an Android NDK (r28 works). Set ANDROID_NDK_ROOT,
# or pass the NDK path as the second argument.
#
# Moving to a newer llama.cpp is: change LLAMA_COMMIT, run this, and check the bench
# (`python -m bench.smart_cleanup`) still says 8 of 8 before committing the new libraries.
set -euo pipefail

LLAMA_COMMIT="${LLAMA_COMMIT:-000778bffea1f7a7a6cb2148efc115f104c6be2d}"
NDK="${ANDROID_NDK_ROOT:-${1:-}}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$(cd "$HERE/../app" && pwd)"   # the Gradle module: src/main/jniLibs, jni/
WORK="${WORK:-$(mktemp -d)}"

if [[ -z "$NDK" || ! -d "$NDK" ]]; then
  echo "No NDK: set ANDROID_NDK_ROOT (or pass its path). Looked at: '${NDK:-unset}'" >&2
  exit 2
fi

echo "llama.cpp $LLAMA_COMMIT → $APP/src/main/jniLibs/arm64-v8a"
mkdir -p "$WORK"
if [[ ! -d "$WORK/llama.cpp/.git" ]]; then
  git clone --filter=blob:none --no-checkout https://github.com/ggml-org/llama.cpp "$WORK/llama.cpp"
fi
# A commit is fetched by its full SHA: a short one is not a ref the server can resolve.
git -C "$WORK/llama.cpp" fetch --depth 1 origin "$LLAMA_COMMIT"
git -C "$WORK/llama.cpp" checkout --detach FETCH_HEAD

# The JNI bridge, its CMakeLists and the Kotlin that calls it are vendored from llama-android
# (MIT): the wrapper is what gives the app `Llama.loadModel` / `Llama.complete`.
mkdir -p "$WORK/jni"
cp "$APP/jni/llama_jni.cpp" "$APP/jni/smart_complete.h" "$APP/jni/CMakeLists.txt" "$WORK/jni/"
cd "$WORK"

cmake -S jni -B build \
  -DLLAMA_DIR="$WORK/llama.cpp" \
  -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI=arm64-v8a \
  -DANDROID_PLATFORM=android-24 \
  -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON \
  -DCMAKE_BUILD_TYPE=Release
cmake --build build --target llama_jni -j "$(nproc)"

STRIP="$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-strip"
mkdir -p "$APP/src/main/jniLibs/arm64-v8a"
for lib in libggml-base.so libggml-cpu.so libggml.so libllama.so libmtmd.so libllama_jni.so; do
  src="$WORK/build/$lib"
  [[ -f "$src" ]] || src="$WORK/build/bin/$lib"
  "$STRIP" --strip-unneeded "$src"
  cp "$src" "$APP/src/main/jniLibs/arm64-v8a/$lib"
done

echo
echo "Done. Six libraries in $APP/src/main/jniLibs/arm64-v8a:"
ls -la "$APP/src/main/jniLibs/arm64-v8a"
echo
echo "They must be 16 KB page aligned (Android 15+). Verify with:"
echo "  \$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf -l <lib>.so | grep LOAD   # align 0x4000"
