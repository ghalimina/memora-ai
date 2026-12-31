// One part of a recording to text, for both phones: the whole text on the first line, then "start<TAB>end<TAB>word" in seconds.
#pragma once
#include <string>
#include "cohere_v2.h"

inline cohere_v2_context* memora_open(const char* path, int threads) {
  cohere_v2_context_params p = cohere_v2_context_default_params();
  p.n_threads = threads;
  p.verbosity = 0;
  p.use_gpu = false;
  p.word_timestamps = true;
  return cohere_v2_init_from_file(path, p);
}

/** False when the model failed. Silence gives an empty text. */
inline bool memora_hear(cohere_v2_context* c, const float* pcm, int n, const char* language, std::string& out) {
  cohere_v2_result* r = cohere_v2_transcribe_ex(c, pcm, n, language, "verbatim");
  if (!r) return false;
  auto line = [](const char* s) { std::string t = s ? s : ""; for (char& x : t) if (x == '\n' || x == '\t' || x == '\r') x = ' '; return t; };
  out = line(r->text);
  for (int i = 0; i < r->n_words; i++) out += "\n" + std::to_string(r->words[i].t0) + "\t" + std::to_string(r->words[i].t1) + "\t" + line(r->words[i].text);
  cohere_v2_result_free(r);
  return true;
}
