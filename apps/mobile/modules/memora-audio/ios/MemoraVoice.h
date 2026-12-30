#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Runs the voice model. Alike voices give alike numbers.
@interface MemoraVoice : NSObject
- (instancetype)init NS_UNAVAILABLE;
- (nullable instancetype)initWithModel:(NSString *)path error:(NSError **)error;
/// `samples`: one sentence, 16 kHz, one channel.
- (nullable NSArray<NSNumber *> *)describe:(const float *)samples count:(NSInteger)count error:(NSError **)error;
@end

NS_ASSUME_NONNULL_END
