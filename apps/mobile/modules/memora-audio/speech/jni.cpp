#include <jni.h>
#include <exception>
#include "hear.h"

// The C code throws when memory runs out. An exception that leaves this file would close the app.
extern "C" JNIEXPORT jlong JNICALL Java_ai_memora_audio_Speech_open(JNIEnv* env, jobject, jstring path, jint threads) {
  const char* p = env->GetStringUTFChars(path, nullptr);
  cohere_v2_context* c = nullptr;
  try { c = memora_open(p, threads); } catch (const std::exception&) {}
  env->ReleaseStringUTFChars(path, p);
  return reinterpret_cast<jlong>(c);
}

extern "C" JNIEXPORT void JNICALL Java_ai_memora_audio_Speech_close(JNIEnv*, jobject, jlong c) {
  cohere_v2_free(reinterpret_cast<cohere_v2_context*>(c));
}

/** UTF-8 bytes, because Java's own string format differs from it. Null when it failed. */
extern "C" JNIEXPORT jbyteArray JNICALL Java_ai_memora_audio_Speech_hear(JNIEnv* env, jobject, jlong c, jfloatArray pcm, jstring language) {
  const char* l = env->GetStringUTFChars(language, nullptr);
  jfloat* samples = env->GetFloatArrayElements(pcm, nullptr);
  std::string out;
  bool ok = false;
  try { ok = samples && memora_hear(reinterpret_cast<cohere_v2_context*>(c), samples, env->GetArrayLength(pcm), l, out); } catch (const std::exception&) {}
  if (samples) env->ReleaseFloatArrayElements(pcm, samples, JNI_ABORT);
  env->ReleaseStringUTFChars(language, l);
  if (!ok) return nullptr;
  jbyteArray bytes = env->NewByteArray(static_cast<jsize>(out.size()));
  if (bytes) env->SetByteArrayRegion(bytes, 0, static_cast<jsize>(out.size()), reinterpret_cast<const jbyte*>(out.data()));
  return bytes;
}
