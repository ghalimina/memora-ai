#include <cstdlib>
#include <cstring>
#include <exception>
#include "hear.h"

// Called from MemoraSpeech.mm. The C code throws when memory runs out, and Swift cannot catch that.
extern "C" void* memora_speech_open(const char* path, int threads) {
  try { return memora_open(path, threads); } catch (const std::exception&) { return nullptr; }
}

extern "C" void memora_speech_close(void* c) { cohere_v2_free(static_cast<cohere_v2_context*>(c)); }

/** UTF-8, to be given back with free(). Null when it failed. */
extern "C" char* memora_speech_hear(void* c, const float* pcm, int n, const char* language) {
  try {
    std::string out;
    return memora_hear(static_cast<cohere_v2_context*>(c), pcm, n, language, out) ? strdup(out.c_str()) : nullptr;
  } catch (const std::exception&) { return nullptr; }
}
