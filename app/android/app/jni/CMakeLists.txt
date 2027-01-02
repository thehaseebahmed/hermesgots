cmake_minimum_required(VERSION 3.22.1)
project(llama_android LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# 16 KB page alignment, so the libraries load on Android 15 and later.
add_link_options(
    "-Wl,-z,max-page-size=16384"
    "-Wl,-z,common-page-size=16384")

# The llama.cpp tree to build against: passed by scripts/build-llama-android.sh, which clones the
# pinned commit. It is not a submodule, so the build stays reproducible without a nested checkout.
set(LLAMA_DIR "${LLAMA_DIR}" CACHE PATH "llama.cpp source tree")
if(NOT EXISTS "${LLAMA_DIR}/CMakeLists.txt")
  message(FATAL_ERROR "LLAMA_DIR does not point at llama.cpp: '${LLAMA_DIR}'")
endif()

# CPU only: no Vulkan, no OpenMP (which would add a libomp.so the app does not ship), no curl, no
# examples, tools or server. Shared libraries, because the app loads them by name.
set(BUILD_SHARED_LIBS    ON  CACHE BOOL "" FORCE)
set(GGML_OPENMP          OFF CACHE BOOL "" FORCE)
set(GGML_VULKAN          OFF CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE       OFF CACHE BOOL "" FORCE)
set(LLAMA_CURL           OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS    OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER   OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS    OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_COMMON   OFF CACHE BOOL "" FORCE)
add_subdirectory(${LLAMA_DIR} ${CMAKE_CURRENT_BINARY_DIR}/llama.cpp)
# The audio encoder/projector runtime for Cohere Transcribe 2 Nano.
add_subdirectory(${LLAMA_DIR}/tools/mtmd ${CMAKE_CURRENT_BINARY_DIR}/mtmd)
set_target_properties(mtmd PROPERTIES LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")

# The bridge the Kotlin wrapper calls: dev.ffmpegkit.llama.LlamaJNI.
add_library(llama_jni SHARED llama_jni.cpp)
find_library(log-lib log)

target_include_directories(llama_jni PRIVATE
    ${LLAMA_DIR}/include
    ${LLAMA_DIR}/ggml/include
    ${LLAMA_DIR}/tools/mtmd)

target_link_libraries(llama_jni
    llama
    mtmd
    ${log-lib})
