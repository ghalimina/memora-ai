#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/** Turns one part of a recording into text on this iPhone (../speech). Use it from one thread at a time. */
@interface MemoraSpeech : NSObject
/** Whether this iPhone has the instructions and the memory that the model needs. */
+ (BOOL)supported;
- (nullable instancetype)initWithModel:(NSString *)path error:(NSError **)error;
/** 16 kHz mono samples to the text, then a line "start<TAB>end<TAB>word" (seconds) for each word. */
- (nullable NSString *)hear:(const float *)samples count:(NSInteger)count language:(NSString *)language error:(NSError **)error;
@end

NS_ASSUME_NONNULL_END
