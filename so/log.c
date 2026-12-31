#include <stdarg.h>
int __android_log_write(int p, const char* t, const char* m) { return 0; }
int __android_log_print(int p, const char* t, const char* f, ...) { return 0; }
int __android_log_vprint(int p, const char* t, const char* f, va_list a) { return 0; }
void __android_log_assert(const char* c, const char* t, const char* f, ...) { __builtin_trap(); }
