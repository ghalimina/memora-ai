// Loads the app's own library and calls it like Kotlin does: one open, then every part. harness <lib.so> <model> <threads> <lang|-> <wav...>
#include <jni.h>
#include <dlfcn.h>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
struct Arr { std::vector<float> f; std::string b; };
static const char* gs(JNIEnv*, jstring s, jboolean*) { return (const char*) s; }
static void rs(JNIEnv*, jstring, const char*) {}
static jsize gl(JNIEnv*, jarray a) { return (jsize) ((Arr*) a)->f.size(); }
static void gf(JNIEnv*, jfloatArray a, jsize s, jsize n, jfloat* o) { memcpy(o, ((Arr*) a)->f.data() + s, n * 4); }
static jbyteArray nb(JNIEnv*, jsize n) { auto* a = new Arr; a->b.resize(n); return (jbyteArray) a; }
static void sb(JNIEnv*, jbyteArray a, jsize s, jsize n, const jbyte* i) { memcpy(&((Arr*) a)->b[s], i, n); }
static void mem(const char* w) { FILE* f = fopen("/proc/self/status", "r"); char l[256]; long p = 0, n = 0, a = 0; while (fgets(l, 256, f)) { sscanf(l, "VmHWM: %ld", &p); sscanf(l, "VmRSS: %ld", &n); sscanf(l, "RssAnon: %ld", &a); } fclose(f); fprintf(stderr, "MEM %s peak %ld MB now %ld MB own %ld MB\n", w, p / 1024, n / 1024, a / 1024); }
int main(int c, char** v) {
  JNINativeInterface t{}; t.GetStringUTFChars = gs; t.ReleaseStringUTFChars = rs; t.GetArrayLength = gl; t.GetFloatArrayRegion = gf; t.NewByteArray = nb; t.SetByteArrayRegion = sb;
  JNIEnv env; env.functions = &t;
  void* h = dlopen(v[1], RTLD_NOW); if (!h) { fprintf(stderr, "%s\n", dlerror()); return 3; }
  auto open = (jlong (*)(JNIEnv*, jobject, jstring, jint)) dlsym(h, "Java_ai_memora_audio_PhoneSpeech_open");
  auto hear = (jbyteArray (*)(JNIEnv*, jobject, jlong, jfloatArray, jstring)) dlsym(h, "Java_ai_memora_audio_PhoneSpeech_hear");
  auto o0 = std::chrono::steady_clock::now();
  jlong m = open(&env, nullptr, (jstring) v[2], atoi(v[3])); if (!m) { fprintf(stderr, "model did not open\n"); return 4; }
  fprintf(stderr, "OPEN %.1fs\n", std::chrono::duration<double>(std::chrono::steady_clock::now() - o0).count()); mem("open");
  for (int i = 5; i < c; i++) {
    FILE* f = fopen(v[i], "rb"); fseek(f, 0, SEEK_END); long n = (ftell(f) - 44) / 2; fseek(f, 44, SEEK_SET);
    std::vector<short> s(n); fread(s.data(), 2, n, f); fclose(f);
    Arr a; for (short x : s) a.f.push_back(x / 32768.f);
    auto t0 = std::chrono::steady_clock::now();
    auto* r = (Arr*) hear(&env, nullptr, m, (jfloatArray) &a, strcmp(v[4], "-") ? (jstring) v[4] : nullptr);
    printf("@@%s %.1f %s\n", v[i], std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(), r ? "ok" : "FAILED");
    if (r) printf("%s\n", r->b.c_str()); fflush(stdout); delete r; mem(strrchr(v[i], '/') + 1);
  }
}
