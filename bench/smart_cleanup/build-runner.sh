#!/usr/bin/env bash
# Build `smart_cli`, the phone's Smart cleanup turn (`app-next/android/app/jni/smart_complete.h`) for
# this host, against the llama.cpp commit the phone's libraries are built from. The bench runs every
# fixture through it, so a run reads the prompt format, the kept prefix and the lookup decoding the
# phone runs rather than another binding's.
#
# Requires: git, cmake 3.22+, ninja or make, and a C++17 compiler. The build lands in
# `.scratch/smart-cli/` (ignored), or in WORK when it is set.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
JNI="$ROOT/app-next/android/app/jni"
# One pinned commit for the phone and the bench: the one the Android build script names.
LLAMA_COMMIT="$(sed -n 's/^LLAMA_COMMIT="\${LLAMA_COMMIT:-\([0-9a-f]*\)}"$/\1/p' \
  "$ROOT/app-next/android/scripts/build-llama-android.sh")"
WORK="${WORK:-$ROOT/.scratch/smart-cli}"

if [[ -z "$LLAMA_COMMIT" ]]; then
  echo "Couldn't read LLAMA_COMMIT from build-llama-android.sh" >&2
  exit 2
fi

mkdir -p "$WORK"
if [[ ! -d "$WORK/llama.cpp/.git" ]]; then
  git clone --filter=blob:none --no-checkout https://github.com/ggml-org/llama.cpp "$WORK/llama.cpp"
fi
git -C "$WORK/llama.cpp" fetch --depth 1 origin "$LLAMA_COMMIT"
git -C "$WORK/llama.cpp" checkout --detach FETCH_HEAD

cmake -S "$WORK/llama.cpp" -B "$WORK/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON \
  -DGGML_OPENMP=OFF -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF \
  -DLLAMA_BUILD_SERVER=OFF -DLLAMA_BUILD_TOOLS=OFF -DLLAMA_BUILD_COMMON=OFF
cmake --build "$WORK/build" --target llama -j "$(nproc 2>/dev/null || sysctl -n hw.ncpu)"

LIBS="$WORK/build/bin"
"${CXX:-c++}" -O2 -std=c++17 -I"$WORK/llama.cpp/include" -I"$WORK/llama.cpp/ggml/include" \
  "$JNI/smart_cli.cpp" -L"$LIBS" -lllama -lggml -lggml-base -Wl,-rpath,"$LIBS" -o "$WORK/smart_cli"

echo "Built $WORK/smart_cli at llama.cpp $LLAMA_COMMIT"
