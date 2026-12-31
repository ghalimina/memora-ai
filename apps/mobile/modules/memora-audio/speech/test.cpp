// speech-test <model> <16 kHz mono .wav> [threads]: the same code as on the phone, for trying it on a computer.
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>
#include "hear.h"
int main(int argc, char** argv) {
  if (argc < 3) return 2;
  FILE* f = fopen(argv[2], "rb");
  if (!f) return 2;
  fseek(f, 0, SEEK_END); long bytes = ftell(f) - 44; fseek(f, 44, SEEK_SET);
  std::vector<int16_t> s(bytes / 2); if (fread(s.data(), 2, s.size(), f) != s.size()) return 2;
  std::vector<float> pcm(s.begin(), s.end()); for (float& x : pcm) x /= 32768.f;
  auto t = [] { return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count(); };
  double a = t(); auto* c = memora_open(argv[1], argc > 3 ? atoi(argv[3]) : 2); if (!c) return 1;
  double b = t(); std::string out; bool ok = memora_hear(c, pcm.data(), (int) pcm.size(), "auto", out); double e = t();
  printf("%s\n", out.c_str()); fprintf(stderr, "open %.1fs, %.1fs of sound in %.1fs\n", b - a, pcm.size() / 16000., e - b);
  cohere_v2_free(c);
  return ok ? 0 : 1;
}
