#import "MemoraSpeech.h"
#import <sys/sysctl.h>

extern "C" void *memora_speech_open(const char *path, int threads);
extern "C" char *memora_speech_hear(void *context, const float *pcm, int n, const char *language);
extern "C" void memora_speech_close(void *context);

static int read(const char *name) {
  int value = 0;
  size_t size = sizeof(value);
  return sysctlbyname(name, &value, &size, nullptr, 0) == 0 ? value : 0;
}

static void report(NSString *text, NSError **error) {
  if (error) *error = [NSError errorWithDomain:@"MemoraSpeech" code:1 userInfo:@{NSLocalizedDescriptionKey: text}];
}

@implementation MemoraSpeech {
  void *_context;
}

+ (BOOL)supported {
  return NSProcessInfo.processInfo.physicalMemory >= 3500000000ULL && read("hw.optional.arm.FEAT_DotProd");
}

- (nullable instancetype)initWithModel:(NSString *)path error:(NSError **)error {
  if (!(self = [super init])) return nil;
  // Only the fast cores: with a slow one, all the others wait for it.
  _context = memora_speech_open(path.fileSystemRepresentation, MIN(4, MAX(2, read("hw.perflevel0.physicalcpu"))));
  if (_context) return self;
  report(@"The model could not be opened", error);
  return nil;
}

- (nullable NSString *)hear:(const float *)samples count:(NSInteger)count language:(NSString *)language error:(NSError **)error {
  char *text = memora_speech_hear(_context, samples, (int)count, language.UTF8String);
  NSString *result = text ? [NSString stringWithUTF8String:text] : nil;
  free(text);
  if (!result) report(@"No result", error);
  return result;
}

- (void)dealloc {
  if (_context) memora_speech_close(_context);
}
@end
