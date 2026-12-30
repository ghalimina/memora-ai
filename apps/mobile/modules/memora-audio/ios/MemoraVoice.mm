#import "MemoraVoice.h"
#import <memory>
#import <onnxruntime/onnxruntime_cxx_api.h>

static void report(const std::exception &e, NSError **error) {
  if (error) *error = [NSError errorWithDomain:@"MemoraVoice" code:1 userInfo:@{NSLocalizedDescriptionKey: @(e.what())}];
}

@implementation MemoraVoice {
  std::unique_ptr<Ort::Env> _env;
  std::unique_ptr<Ort::Session> _session;
}

- (nullable instancetype)initWithModel:(NSString *)path error:(NSError **)error {
  if (!(self = [super init])) return nil;
  try {
    _env = std::make_unique<Ort::Env>(ORT_LOGGING_LEVEL_WARNING, "memora");
    _session = std::make_unique<Ort::Session>(*_env, path.fileSystemRepresentation, Ort::SessionOptions());
    return self;
  } catch (const std::exception &e) {
    report(e, error);
    return nil;
  }
}

- (nullable NSArray<NSNumber *> *)describe:(const float *)samples count:(NSInteger)count error:(NSError **)error {
  try {
    const int64_t shape[] = {1, count};
    const char *input = "audio", *output = "embedding";
    auto memory = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    auto audio = Ort::Value::CreateTensor<float>(memory, const_cast<float *>(samples), (size_t)count, shape, 2);
    auto result = _session->Run(Ort::RunOptions{nullptr}, &input, &audio, 1, &output, 1);
    const float *numbers = result[0].GetTensorData<float>();
    const size_t size = result[0].GetTensorTypeAndShapeInfo().GetElementCount();
    NSMutableArray<NSNumber *> *list = [NSMutableArray arrayWithCapacity:size];
    for (size_t i = 0; i < size; i++) [list addObject:@(numbers[i])];
    return list;
  } catch (const std::exception &e) {
    report(e, error);
    return nil;
  }
}

@end
