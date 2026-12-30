// Lets the app run Cohere Transcribe 2.0 Nano on the phone. The model code is CrispASR's (MIT); this file only connects it to Kotlin.
#include <jni.h>
#include <cstdio>
#include <string>
#include <vector>
#include "cohere_v2.h"

extern "C" JNIEXPORT jlong JNICALL Java_ai_memora_audio_PhoneSpeech_open(JNIEnv* env, jobject, jstring path, jint threads) {
  const char* p = env->GetStringUTFChars(path, nullptr);
  if (!p) return 0;
  cohere_v2_context* ctx = nullptr;
  try {
    auto params = cohere_v2_context_default_params();
    params.n_threads = threads;
    params.verbosity = 0;
    params.use_gpu = false;
    params.word_timestamps = true;
    ctx = cohere_v2_init_from_file(p, params);
  } catch (...) { ctx = nullptr; }
  env->ReleaseStringUTFChars(path, p);
  return reinterpret_cast<jlong>(ctx);
}

/** UTF-8 lines. First the whole text, then "start<TAB>end<TAB>word" in seconds. Null when it failed. */
extern "C" JNIEXPORT jbyteArray JNICALL Java_ai_memora_audio_PhoneSpeech_hear(JNIEnv* env, jobject, jlong handle, jfloatArray audio, jstring language) {
  auto* ctx = reinterpret_cast<cohere_v2_context*>(handle);
  if (!ctx || !audio) return nullptr;
  std::string out;
  try {
    std::vector<float> samples(env->GetArrayLength(audio));
    env->GetFloatArrayRegion(audio, 0, static_cast<jsize>(samples.size()), samples.data());
    std::string lang;
    if (language) {
      const char* l = env->GetStringUTFChars(language, nullptr);
      if (!l) return nullptr;
      lang = l;
      env->ReleaseStringUTFChars(language, l);
    }
    auto* r = cohere_v2_transcribe_with_timestamps(ctx, samples.data(), static_cast<int>(samples.size()), lang.empty() ? nullptr : lang.c_str(), nullptr, true);
    if (!r) return nullptr;
    auto line = [](const char* s) { std::string t = s ? s : ""; for (char& c : t) if (c == '\n' || c == '\t' || c == '\r') c = ' '; return t; };
    out = line(r->text);
    char times[64];
    for (int i = 0; i < r->n_words; i++) {
      std::snprintf(times, sizeof times, "\n%.3f\t%.3f\t", r->words[i].t0, r->words[i].t1);
      out += times + line(r->words[i].text);
    }
    cohere_v2_result_free(r);
  } catch (...) { return nullptr; }
  jbyteArray bytes = env->NewByteArray(static_cast<jsize>(out.size()));
  if (bytes) env->SetByteArrayRegion(bytes, 0, static_cast<jsize>(out.size()), reinterpret_cast<const jbyte*>(out.data()));
  return bytes;
}

extern "C" JNIEXPORT void JNICALL Java_ai_memora_audio_PhoneSpeech_close(JNIEnv*, jobject, jlong handle) {
  cohere_v2_free(reinterpret_cast<cohere_v2_context*>(handle));
}
